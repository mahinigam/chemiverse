/**
 * KINETIC MONOCHROME OS — Kinetic Primitives & Tactile Foley
 */

const activeScrambles = new WeakMap();

export function scrambleText(el, targetText, { duration = 260, glyphs = '/\\#_:*+~' } = {}) {
  if (!el || typeof targetText !== 'string') return;
  const prev = activeScrambles.get(el);
  if (prev) cancelAnimationFrame(prev);

  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !targetText.length) {
    el.textContent = targetText;
    return;
  }

  const start = performance.now();
  const step = (now) => {
    const progress = Math.min((now - start) / duration, 1);
    const locked = Math.floor(progress * targetText.length);
    let out = '';
    for (let i = 0; i < targetText.length; i++) {
      if (i < locked || targetText[i] === ' ') out += targetText[i];
      else out += glyphs[Math.floor(Math.random() * glyphs.length)];
    }
    el.textContent = out;
    if (progress < 1) {
      activeScrambles.set(el, requestAnimationFrame(step));
    } else {
      activeScrambles.delete(el);
    }
  };
  activeScrambles.set(el, requestAnimationFrame(step));
}

export function asciiBar(ratio, width = 10) {
  const clamped = Math.max(0, Math.min(1, ratio));
  const filled = Math.round(clamped * width);
  return '▓'.repeat(filled) + '░'.repeat(width - filled);
}

export function brailleSparkline(values) {
  if (!values || !values.length) return '';
  const ramp = ['⠀', '⣀', '⣄', '⣤', '⣦', '⣶', '⣷', '⣿'];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values.map((v) => {
    const idx = Math.round(((v - min) / span) * (ramp.length - 1));
    return ramp[idx];
  }).join('');
}

let audioCtx = null;
export function playTick(type = 'click') {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    const now = audioCtx.currentTime;
    const profiles = {
      click:   { freq: 520, end: 240, dur: 0.03, vol: 0.035, wave: 'triangle' },
      confirm: { freq: 440, end: 660, dur: 0.09, vol: 0.045, wave: 'sine' },
      error:   { freq: 190, end: 110, dur: 0.12, vol: 0.05,  wave: 'sawtooth' }
    };
    const p = profiles[type] || profiles.click;

    osc.type = p.wave;
    osc.frequency.setValueAtTime(p.freq, now);
    osc.frequency.exponentialRampToValueAtTime(p.end, now + p.dur);

    gain.gain.setValueAtTime(p.vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);

    osc.start(now);
    osc.stop(now + p.dur);
  } catch { /* Ignore autoplay restrictions until user gesture */ }
}
