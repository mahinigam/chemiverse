/**
 * KINETIC MONOCHROME OS — Pluggable Living ASCII Engine
 * Framework-agnostic. Reads active CSS mood tokens dynamically.
 */
export class LivingField {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.behavior = options.behavior || 'quantumWavefield';
    this.cellW = options.cellW || 10;
    this.cellH = options.cellH || 15;
    this.intensity = options.intensity ?? 1.0;

    this.state = 'idle'; // 'idle' | 'thinking' | 'surge' | 'error'
    this.time = 0;
    this.speed = 1;
    this.targetSpeed = 1;
    this.mouse = { x: -999, y: -999, nx: 0, ny: 0 };
    this.palette = {};
    this.raf = null;

    this.syncPalette();
    this.resize();

    this.moodObserver = new MutationObserver(() => this.syncPalette());
    this.moodObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mood'] });

    this._onResize = () => this.resize();
    this._onMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = (e.clientX - rect.left) / this.cellW;
      this.mouse.y = (e.clientY - rect.top) / this.cellH;
      this.mouse.nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      this.mouse.ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };

    window.addEventListener('resize', this._onResize);
    window.addEventListener('pointermove', this._onMove, { passive: true });
  }

  syncPalette() {
    const s = getComputedStyle(document.documentElement);
    const get = (v, fb) => s.getPropertyValue(v).trim() || fb;
    this.palette = {
      bg:     get('--canvas-bg', '#121417'),
      c1:     get('--ascii-1', '#232830'),
      c2:     get('--ascii-2', '#3F4754'),
      c3:     get('--ascii-3', '#727E91'),
      c4:     get('--ascii-4', '#D4DCE8'),
      accent: get('--accent-primary', '#E2A459'),
      err:    get('--state-err', '#DF6464'),
    };
  }

  setBehavior(behavior) { this.behavior = behavior; }

  setState(nextState) {
    this.state = nextState;
    const speeds = { idle: 1.0, thinking: 2.2, surge: 3.2, error: 2.6 };
    this.targetSpeed = speeds[nextState] ?? 1.0;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
    this.cols = Math.ceil(w / this.cellW);
    this.rows = Math.ceil(h / this.cellH);
  }

  static BEHAVIORS = {
    // Domain-tailored Chemiverse orbital wavefunction & nodal contour field.
    // Nodal shells breathe outward from the nucleus; angular lobes phase-shift
    // against them so crests read as orbital interference rather than noise.
    quantumWavefield(x, y, ctx) {
      const { t, cols, rows, mx, my, state } = ctx;
      const cx = cols * 0.5 + mx * 4.2;
      const cy = rows * 0.46 + my * 2.4;
      const dx = (x - cx) * 0.66;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      const theta = Math.atan2(dy, dx);
      const swirl = state === 'thinking' ? t * 1.9
        : state === 'surge' ? -t * 1.5
        : state === 'error' ? t * 2.3
        : t * 0.48;
      const shell = Math.sin(r * 0.52 - swirl + Math.cos(theta * 2 + t * 0.35) * 1.35);
      const lobe = Math.cos(theta * 3 + r * 0.14 - t * 0.22);
      const psi = shell * 0.82 + lobe * 0.18;

      if (psi > 0.92) return { ch: state === 'surge' ? '*' : '+', level: 4 };
      if (psi > 0.78) return { ch: (x + y) % 2 ? '/' : '\\', level: 3 };
      if (psi > 0.60 && (x + y) % 3 === 0) return { ch: '·', level: 2 };
      if (psi > 0.42 && (x * y) % 5 === 0) return { ch: '.', level: 1 };
      if (Math.sin(x * 19.3 + y * 43.7) > 0.996) {
        return { ch: Math.sin(t * 2.5 + x) > 0 ? '`' : '.', level: 1 };
      }
      return null;
    },

    // Crystal-plane lattice: sparse nodes and cleavage traces.
    lattice(x, y, ctx) {
      const { t } = ctx;
      const gx = (x + 3) % 7;
      const gy = (y + 2) % 5;
      const drift = Math.sin(t * 0.45 + y * 0.22 + x * 0.08);
      if (gx === 0 && gy === 2) return { ch: '+', level: 3 };
      if (gy === 0 && gx === 3) return { ch: '·', level: 1 };
      if (drift > 0.93 && (x + y) % 2 === 0) return { ch: '/', level: 2 };
      if (drift < -0.95 && (x + y) % 3 === 0) return { ch: '\\', level: 2 };
      return null;
    },

    topography(x, y, ctx) {
      const { t, mx, my } = ctx;
      const nx = x * 0.08 + mx * 0.4;
      const ny = y * 0.12 + my * 0.4;
      const v = Math.sin(nx + Math.cos(ny + t * 0.7)) + Math.cos(nx * 0.6 - ny * 0.8 + t * 0.4);
      const band = Math.abs((v * 2.4) % 1);
      if (band < 0.09) return { ch: '=', level: 4 };
      if (band < 0.18) return { ch: '~', level: 3 };
      if (band < 0.25 && (x + y) % 2 === 0) return { ch: '.', level: 2 };
      return null;
    },

    orbital(x, y, ctx) {
      const { t, cols, rows, mx, my } = ctx;
      const dx = (x - cols * 0.5 + mx * 4) * 0.65;
      const dy = y - rows * 0.52 + my * 2.5;
      const dist = Math.hypot(dx, dy);
      const r1 = Math.min(cols, rows) * 0.22;
      const r2 = r1 * 1.85;
      const pulse = Math.sin(t * 1.5 + dist * 0.2) * 0.8;
      if (dist > r1 + pulse && dist < r2 + pulse) {
        const glyphs = ['w', 'm', 'M', '/', '\\', '#'];
        const idx = Math.abs(Math.floor(x + y + t * 3)) % glyphs.length;
        return { ch: glyphs[idx], level: dist > (r1 + r2) * 0.5 ? 3 : 2 };
      }
      if (dist >= r2 && dist < r2 * 1.18 && (x + y) % 3 === 0) {
        return { ch: '/', level: 2 };
      }
      if (Math.sin(x * 12.98 + y * 78.23) > 0.992) {
        return { ch: Math.sin(t * 3 + x) > 0 ? '.' : '`', level: 2 };
      }
      return null;
    },

    constellation(x, y, ctx) {
      const { t, cols, rows, state } = ctx;
      const dx = (x - cols * 0.5) * 0.65;
      const dy = y - rows * 0.5;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const swirl = state === 'thinking' ? t * 2.4 : t * 0.7;
      const wave = Math.sin(dist * 0.45 - swirl + Math.sin(angle * 3 + t) * 1.4);
      if (wave > 0.86) return { ch: state === 'thinking' ? '*' : '+', level: 4 };
      if (wave > 0.68) return { ch: (x + y) % 2 ? '/' : '\\', level: 3 };
      if (wave > 0.48 && (x * y) % 3 === 0) return { ch: ':', level: 2 };
      if (wave > 0.35 && (x + y) % 5 === 0) return { ch: '.', level: 1 };
      return null;
    },

    currents(x, y, ctx) {
      const { t } = ctx;
      const stream = Math.sin(x * 0.14 - t * 2.6 + Math.sin(y * 0.25) * 2.2);
      const grain = Math.sin(x * 37.1 + y * 19.7);
      if (stream > 0.82 && grain > 0.1) return { ch: '/', level: 3 };
      if (stream > 0.55 && grain > 0.55) return { ch: '-', level: 2 };
      if (stream > 0.25 && grain > 0.82) return { ch: '.', level: 1 };
      return null;
    }
  };

  start() {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let last = 0;
    const interval = 1000 / 24;

    const loop = (now) => {
      if (now - last >= interval) {
        last = now;
        this.speed += (this.targetSpeed - this.speed) * 0.07;
        this.time += (reduced ? 0.004 : 0.025) * this.speed;

        const { ctx, cols, rows, cellW, cellH, palette } = this;
        ctx.fillStyle = palette.bg;
        ctx.fillRect(0, 0, this.w, this.h);
        ctx.font = `${Math.floor(cellH * 0.85)}px "JetBrains Mono", monospace`;
        ctx.textBaseline = 'top';
        // Thermal regime drives the substrate: colder reads starker, hotter
        // reads more energetic. Never louder than the crisp HUD in front of it.
        ctx.globalAlpha = Math.max(0.7, Math.min(1, 0.66 + this.intensity * 0.24));

        const fn = typeof this.behavior === 'function'
          ? this.behavior
          : LivingField.BEHAVIORS[this.behavior] || LivingField.BEHAVIORS.quantumWavefield;

        const frameCtx = {
          t: this.time, cols, rows,
          mx: this.mouse.nx, my: this.mouse.ny,
          state: this.state
        };

        const levels = [null, palette.c1, palette.c2, palette.c3, palette.c4];

        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            const md = Math.hypot(x - this.mouse.x, (y - this.mouse.y) * 1.4);
            const ripple = md < 7 * this.intensity ? 1 - md / (7 * this.intensity) : 0;

            const cell = fn(x, y, frameCtx);
            let color = cell ? levels[cell.level] : null;
            let ch = cell ? cell.ch : null;

            if (this.state === 'error' && Math.random() < 0.015) {
              ch = ['!', '?', '#', '/'][Math.floor(Math.random() * 4)];
              color = palette.err;
            } else if (ripple > 0.22 && Math.random() < ripple * 0.65) {
              ch = ripple > 0.62 ? '+' : '/';
              color = palette.accent;
            }

            if (ch && color) {
              ctx.fillStyle = color;
              ctx.fillText(ch, x * cellW, y * cellH);
            }
          }
        }

        ctx.globalAlpha = 1;
      }
      if (!reduced || this.time < 0.05) {
        this.raf = requestAnimationFrame(loop);
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.moodObserver.disconnect();
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('pointermove', this._onMove);
  }
}
