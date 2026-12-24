/**
 * RISOGRAPH PRESS — Living Orbital Disc & Stipple Substrate Engine
 * Framework-agnostic. Reads active CSS mood tokens dynamically.
 * Preserves the exact state API: 'idle' | 'thinking' | 'surge' | 'error'.
 */
export class LivingField {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.behavior = options.behavior || 'quantumWavefield';
    this.intensity = options.intensity ?? 1.0;

    this.state = 'idle'; // 'idle' | 'thinking' | 'surge' | 'error'
    this.time = 0;
    this.speed = 1;
    this.targetSpeed = 1;
    this.pulseRadius = 0;
    this.pulseAlpha = 0;
    this.mouse = { x: -999, y: -999, nx: 0, ny: 0 };
    this.palette = {};
    this.discs = [];
    this.marks = [];
    this.raf = null;

    this.syncPalette();
    this.resize();
    this._seedElements();

    this.moodObserver = new MutationObserver(() => this.syncPalette());
    this.moodObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mood'] });

    this._onResize = () => {
      this.resize();
      this._seedElements();
    };
    this._onMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouse.x = e.clientX - rect.left;
      this.mouse.y = e.clientY - rect.top;
      this.mouse.nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      this.mouse.ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    };

    window.addEventListener('resize', this._onResize);
    window.addEventListener('pointermove', this._onMove, { passive: true });
  }

  syncPalette() {
    const s = getComputedStyle(document.documentElement);
    const get = (v, fb) => s.getPropertyValue(v).trim() || fb;
    this.palette = {
      bg:     get('--canvas-bg', '#E9C9A9'),
      edge:   get('--canvas-edge', '#DFBA96'),
      ink:    get('--ink-primary', '#28194E'),
      accent: get('--accent-primary', '#DF7D53'),
      mauve:  get('--accent-mauve', '#A86457'),
      cream:  get('--surface-elevated', '#F6E2CC'),
      err:    get('--state-err', '#A32737'),
    };
  }

  setBehavior(behavior) {
    this.behavior = behavior || 'quantumWavefield';
    this._seedElements();
  }

  setState(nextState) {
    const prev = this.state;
    this.state = nextState;
    const speeds = { idle: 1.0, thinking: 2.3, surge: 2.8, error: 1.8 };
    this.targetSpeed = speeds[nextState] ?? 1.0;
    if (nextState === 'surge' && prev !== 'surge') {
      this.pulseRadius = 12;
      this.pulseAlpha = 0.55;
    }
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
  }

  _rand(seed) {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  _seedElements() {
    const w = this.w || 1440;
    const h = this.h || 900;
    const discCount = Math.max(8, Math.min(18, Math.floor((w * h) / 95000)));
    this.discs = [];

    // Place discs primarily in the calm margins so they frame the periodic table
    for (let i = 0; i < discCount; i++) {
      const r1 = this._rand(i * 3.1 + 1);
      const r2 = this._rand(i * 7.3 + 2);
      const r3 = this._rand(i * 11.7 + 3);
      const r4 = this._rand(i * 5.9 + 4);
      const onLeft = i % 2 === 0;
      const x = onLeft
        ? w * (0.02 + r1 * 0.14)
        : w * (0.84 + r1 * 0.14);
      const y = h * (0.06 + r2 * 0.88);
      this.discs.push({
        x,
        y,
        baseX: x,
        baseY: y,
        r: 10 + r3 * 22,
        tilt: (r4 - 0.5) * 0.7,
        thickness: 3.5 + r3 * 5,
        phase: r1 * Math.PI * 2,
        speed: 0.4 + r2 * 0.65,
        kind: i % 3 === 0 ? 'accent' : i % 3 === 1 ? 'mauve' : 'cream',
        hollow: i % 5 === 0,
      });
    }

    // Fine registration crosshairs (+)
    this.marks = [];
    const markCount = Math.max(10, Math.min(24, Math.floor((w * h) / 72000)));
    for (let i = 0; i < markCount; i++) {
      this.marks.push({
        x: this._rand(i * 9.7 + 41) * w,
        y: this._rand(i * 4.3 + 19) * h,
        size: 5 + this._rand(i * 2.1 + 7) * 7,
        phase: this._rand(i * 6.2 + 3) * Math.PI * 2,
      });
    }
  }

  _drawDisc(d, ox, oy) {
    const { ctx, palette } = this;
    const x = d.x + ox;
    const y = d.y + oy;
    const ry = d.r * 0.58;
    const inkColor = this.state === 'error' ? palette.err : palette.ink;
    const faceColor = d.kind === 'accent'
      ? palette.accent
      : d.kind === 'mauve'
        ? palette.mauve
        : palette.cream;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(d.tilt);

    if (d.hollow) {
      // Minimal ringed orbital disc
      ctx.globalAlpha = 0.28;
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([2.5, 2.5]);
      ctx.beginPath();
      ctx.ellipse(0, 0, d.r, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      return;
    }

    // Hard risograph indigo underside bevel (echoing coin shadow rims)
    ctx.globalAlpha = 0.30;
    ctx.fillStyle = inkColor;
    ctx.beginPath();
    ctx.ellipse(0, d.thickness, d.r, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Side band connecting rim to top face
    ctx.fillRect(-d.r, 0, d.r * 2, d.thickness);

    // Top face
    ctx.globalAlpha = 0.34;
    ctx.fillStyle = faceColor;
    ctx.beginPath();
    ctx.ellipse(0, 0, d.r, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp ink rim outline
    ctx.globalAlpha = 0.36;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.ellipse(0, 0, d.r, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle stippled dots on top face
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = inkColor;
    for (let i = 0; i < 6; i++) {
      const a = d.phase + i * 1.1;
      const rr = (i % 2 === 0 ? 0.42 : 0.68) * d.r;
      ctx.fillRect(Math.cos(a) * rr, Math.sin(a) * rr * 0.52, 1.3, 1.3);
    }

    ctx.restore();
  }

  _drawNodalRings() {
    const { ctx, w, h, palette, time, behavior } = this;
    const cx = w * 0.5 + this.mouse.nx * 18;
    const cy = h * 0.42 + this.mouse.ny * 12;
    const maxR = Math.max(w, h) * 0.58;

    ctx.save();
    ctx.strokeStyle = this.state === 'error' ? palette.err : palette.ink;

    if (behavior === 'lattice') {
      // Subtle isometric dot matrix
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = palette.ink;
      const step = 44;
      for (let y = 20; y < h; y += step) {
        for (let x = 20; x < w; x += step) {
          const shift = Math.sin(time * 0.6 + x * 0.01 + y * 0.01) * 1.6;
          ctx.beginPath();
          ctx.arc(x + shift, y, 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      return;
    }

    const ringCount = behavior === 'orbital' ? 6 : 4;
    const direction = this.state === 'thinking' ? -1 : 1;
    for (let i = 1; i <= ringCount; i++) {
      const base = (i / (ringCount + 0.5)) * maxR;
      const drift = Math.sin(time * 0.7 * direction + i * 1.3) * 12;
      const r = Math.max(40, base + drift);
      ctx.globalAlpha = this.state === 'thinking' ? 0.11 : 0.065;
      ctx.lineWidth = i % 2 === 0 ? 1.1 : 0.8;
      ctx.setLineDash(i % 2 === 0 ? [3, 6] : [1, 8]);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  _drawMarks() {
    const { ctx, palette, marks, time } = this;
    ctx.save();
    ctx.strokeStyle = this.state === 'error' ? palette.err : palette.ink;
    ctx.lineWidth = 1.0;

    for (const m of marks) {
      const pulse = 0.14 + 0.08 * Math.sin(time * 1.1 + m.phase);
      ctx.globalAlpha = pulse;
      const s = m.size * 0.5;
      ctx.beginPath();
      ctx.moveTo(m.x - s, m.y);
      ctx.lineTo(m.x + s, m.y);
      ctx.moveTo(m.x, m.y - s);
      ctx.lineTo(m.x, m.y + s);
      ctx.stroke();
    }
    ctx.restore();
  }

  start() {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let last = 0;
    const interval = 1000 / 30;

    const loop = (now) => {
      if (now - last >= interval) {
        last = now;
        this.speed += (this.targetSpeed - this.speed) * 0.08;
        this.time += (reduced ? 0.002 : 0.018) * this.speed;

        const { ctx, w, h, palette } = this;

        // Warm paper ground with gentle edge vignette
        const grad = ctx.createRadialGradient(w * 0.5, h * 0.35, Math.min(w, h) * 0.12, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
        grad.addColorStop(0, palette.bg);
        grad.addColorStop(1, palette.edge);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        this._drawNodalRings();
        this._drawMarks();

        // Drift & subtle parallax on orbital discs
        const ox = this.mouse.nx * -10;
        const oy = this.mouse.ny * -6;
        for (const d of this.discs) {
          d.y = d.baseY + Math.sin(this.time * d.speed + d.phase) * (this.state === 'thinking' ? 14 : 8);
          d.x = d.baseX + Math.cos(this.time * d.speed * 0.6 + d.phase) * 4;
          this._drawDisc(d, ox, oy);
        }

        // Reaction completion radial ink pulse
        if (this.pulseAlpha > 0.01) {
          this.pulseRadius += 28;
          this.pulseAlpha *= 0.91;
          ctx.save();
          ctx.strokeStyle = palette.accent;
          ctx.globalAlpha = this.pulseAlpha;
          ctx.lineWidth = 2.4;
          ctx.setLineDash([6, 8]);
          ctx.beginPath();
          ctx.arc(w * 0.5, h * 0.48, this.pulseRadius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }
      if (!reduced || this.time < 0.02) {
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
