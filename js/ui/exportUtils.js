// js/ui/exportUtils.js
// ============================================================================
// Pure export helpers for Chemiverse geometries, reaction results, text files,
// and WebGL/canvas PNG snapshots. Safe to import in Node (no DOM at load time).
// ============================================================================

function extractCoords(atom) {
  if (Array.isArray(atom?.position)) {
    return [Number(atom.position[0]) || 0, Number(atom.position[1]) || 0, Number(atom.position[2]) || 0];
  }
  if (atom?.position && typeof atom.position === 'object') {
    return [Number(atom.position.x) || 0, Number(atom.position.y) || 0, Number(atom.position.z) || 0];
  }
  if (Array.isArray(atom?.pos)) {
    return [Number(atom.pos[0]) || 0, Number(atom.pos[1]) || 0, Number(atom.pos[2]) || 0];
  }
  return [Number(atom?.x) || 0, Number(atom?.y) || 0, Number(atom?.z) || 0];
}

function fmtCoord(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(6) : '0.000000';
}

/**
 * Convert a Chemiverse molecular or crystal geometry object into a standard
 * XYZ coordinate file string (Ångströms).
 *
 * @param {{ atoms?: Array<object> }} geometry
 * @param {string} [title]
 * @returns {string}
 */
export function geometryToXYZ(geometry, title = 'Chemiverse structure') {
  const atoms = Array.isArray(geometry?.atoms) ? geometry.atoms : [];
  const header = String(title || 'Chemiverse structure').replace(/[\r\n]+/g, ' ').trim();
  const lines = [String(atoms.length), header];

  for (const atom of atoms) {
    const symbol = String(atom?.symbol || atom?.element || 'X').trim() || 'X';
    const [x, y, z] = extractCoords(atom);
    lines.push(`${symbol.padEnd(2)} ${fmtCoord(x).padStart(12)} ${fmtCoord(y).padStart(12)} ${fmtCoord(z).padStart(12)}`);
  }

  return `${lines.join('\n')}\n`;
}

/**
 * Serialize a reactor result together with optional metadata as clean JSON.
 * Handles circular references and BigInt values safely.
 *
 * @param {object} result
 * @param {object} [meta]
 * @returns {string}
 */
export function resultToJSON(result, meta = {}) {
  const payload = {
    schema: 'chemiverse.reaction.v1',
    exportedAt: new Date().toISOString(),
    meta: meta && typeof meta === 'object' ? meta : {},
    result: result ?? null,
  };

  const seen = new WeakSet();
  return JSON.stringify(payload, (_key, value) => {
    if (typeof value === 'bigint') return value.toString();
    if (typeof value === 'function') return undefined;
    if (value && typeof value === 'object') {
      if (seen.has(value)) return '[Circular]';
      seen.add(value);
    }
    return value;
  }, 2);
}

/**
 * Trigger a browser download for a text payload.
 * Returns false gracefully when called outside a DOM environment.
 *
 * @param {string} filename
 * @param {string} content
 * @param {string} [mimeType]
 * @returns {boolean}
 */
export function downloadText(filename, content, mimeType = 'text/plain;charset=utf-8') {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return false;
  }
  const safeName = String(filename || 'chemiverse-export.txt').trim() || 'chemiverse-export.txt';
  const blob = new Blob([String(content ?? '')], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => {
    try { URL.revokeObjectURL(url); } catch { /* ignore */ }
  }, 250);
  return true;
}

/**
 * Capture a WebGL/2D canvas as a PNG download.
 * Accepts a canvas element, a wrapper element containing a canvas, or a CSS selector.
 * Handles missing canvas or tainted/unavailable WebGL contexts gracefully.
 *
 * @param {HTMLCanvasElement|HTMLElement|string|null} canvas
 * @param {string} [filename]
 * @returns {boolean}
 */
export function downloadCanvasPNG(canvas, filename = 'chemiverse-structure.png') {
  if (typeof document === 'undefined' || !canvas) return false;

  let target = canvas;
  if (typeof target === 'string') {
    target = document.querySelector(target);
  }
  if (!target) return false;

  // Allow passing the viewport container div holding the Three.js canvas.
  if (target.tagName !== 'CANVAS' && typeof target.querySelector === 'function') {
    target = target.querySelector('canvas');
  }
  if (!target || typeof target.toDataURL !== 'function') return false;

  let dataUrl = '';
  try {
    dataUrl = target.toDataURL('image/png');
  } catch {
    return false;
  }
  if (!dataUrl || !dataUrl.startsWith('data:image/png')) return false;

  const safeName = String(filename || 'chemiverse-structure.png').trim() || 'chemiverse-structure.png';
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = safeName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}
