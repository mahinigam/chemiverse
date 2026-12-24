// js/ui/ellinghamChart.js
// ============================================================================
// Pure inline SVG renderer for ΔG(T) Ellingham-style diagrams.
// Styled strictly in Chemiverse's Risograph Press 4-ink design tokens.
// Zero external dependencies; safe to call in Node or the browser.
// ============================================================================

const CURVE_INKS = [
  'var(--accent-primary, #DF7D53)',  // terracotta
  'var(--accent-mauve, #A86457)',    // mauve
  'var(--state-ok, #2F6652)',        // sage
  'var(--ink-primary, #28194E)',     // midnight indigo
  'var(--state-warn, #9E5118)',      // ochre
  'var(--state-err, #A32737)',       // crimson
];

const CURVE_DASHES = ['', '', '7 3.5', '2.5 3', '9 3 2 3', '4 3'];

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function niceStep(range, targetTicks = 5) {
  if (!Number.isFinite(range) || range <= 0) return 100;
  const rough = range / Math.max(1, targetTicks);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  if (norm <= 1.5) return 1 * mag;
  if (norm <= 3) return 2 * mag;
  if (norm <= 7) return 5 * mag;
  return 10 * mag;
}

function fmtTemp(t) {
  return `${Math.round(t)} K`;
}

function fmtDG(val) {
  if (Math.abs(val) < 1e-6) return '0';
  if (Math.abs(val) >= 1000) return `${Math.round(val)}`;
  return `${Number(val.toFixed(0))}`;
}

function emptySVG(width, height, message) {
  return `<svg class="ellingham-svg" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="Ellingham diagram empty">
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="6" fill="var(--surface-elevated, #FBECE0)" stroke="var(--ink-primary, #28194E)" stroke-width="1.5"/>
  <text x="${width / 2}" y="${height / 2}" text-anchor="middle" fill="var(--ink-secondary, #4E3D72)" font-family="var(--font-mono, monospace)" font-size="12">${esc(message)}</text>
</svg>`;
}

/**
 * Render an inline SVG Ellingham ΔG(T) chart from `sweepEllingham()` output.
 *
 * @param {{ tMin?: number, tMax?: number, temperatures?: number[], curves?: Array<object>, crossovers?: Array<object>, zeroCrossings?: Array<object> }} data
 * @param {{ currentT?: number, width?: number, height?: number }} [options]
 * @returns {string}
 */
export function renderEllinghamSVG(data, options = {}) {
  const width = Math.max(320, Number(options.width) || 760);
  const height = Math.max(200, Number(options.height) || 300);
  const currentT = Number.isFinite(Number(options.currentT)) ? Number(options.currentT) : 298;

  if (!data || !Array.isArray(data.curves) || !data.curves.length) {
    return emptySVG(width, height, 'NO COMPETING ΔG(T) CURVES AT THIS COMPOSITION');
  }

  const curves = data.curves
    .filter((c) => c && Array.isArray(c.values) && c.values.length > 1)
    .slice(0, 6);

  if (!curves.length) {
    return emptySVG(width, height, 'INSUFFICIENT TEMPERATURE SWEEP DATA');
  }

  const temps = Array.isArray(data.temperatures) && data.temperatures.length > 1
    ? data.temperatures
    : Array.from({ length: curves[0].values.length }, (_, i) => {
      const t0 = Number(data.tMin) || 298;
      const t1 = Number(data.tMax) || 3000;
      return t0 + ((t1 - t0) * i) / Math.max(1, curves[0].values.length - 1);
    });

  const tMin = Number.isFinite(Number(data.tMin)) ? Number(data.tMin) : Math.min(...temps);
  const tMax = Number.isFinite(Number(data.tMax)) ? Number(data.tMax) : Math.max(...temps);
  const tSpan = Math.max(1, tMax - tMin);

  // Collect finite ΔG values to determine vertical bounds (always include 0).
  const allY = [0];
  for (const curve of curves) {
    for (const v of curve.values) {
      if (Number.isFinite(v)) allY.push(v);
    }
  }
  let yMin = Math.min(...allY);
  let yMax = Math.max(...allY);
  if (yMax - yMin < 10) {
    yMin -= 50;
    yMax += 50;
  } else {
    const pad = (yMax - yMin) * 0.1;
    yMin -= pad;
    yMax += pad;
  }
  const ySpan = Math.max(1, yMax - yMin);

  // Layout padding (extra bottom room for inline legend strip)
  const legendRows = Math.ceil(curves.length / 3);
  const padL = 62;
  const padR = 24;
  const padT = 26;
  const padB = 40 + legendRows * 18;
  const plotW = width - padL - padR;
  const plotH = Math.max(80, height - padT - padB);

  const xOf = (t) => padL + ((t - tMin) / tSpan) * plotW;
  const yOf = (g) => padT + plotH - ((g - yMin) / ySpan) * plotH;

  // Ticks
  const xStep = niceStep(tSpan, 6);
  const xTicks = [];
  const firstX = Math.ceil(tMin / xStep) * xStep;
  for (let t = firstX; t <= tMax + 1e-6; t += xStep) xTicks.push(t);

  const yStep = niceStep(ySpan, 5);
  const yTicks = [];
  const firstY = Math.ceil(yMin / yStep) * yStep;
  for (let g = firstY; g <= yMax + 1e-6; g += yStep) yTicks.push(g);

  // Grid & axes
  const gridParts = [];
  for (const g of yTicks) {
    const y = yOf(g).toFixed(1);
    gridParts.push(
      `<line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="var(--ink-primary, #28194E)" stroke-opacity="0.12" stroke-width="1"/>`,
      `<text x="${padL - 8}" y="${(Number(y) + 3.5).toFixed(1)}" text-anchor="end" fill="var(--ink-secondary, #4E3D72)" font-family="var(--font-mono, monospace)" font-size="10">${esc(fmtDG(g))}</text>`,
    );
  }
  for (const t of xTicks) {
    const x = xOf(t).toFixed(1);
    gridParts.push(
      `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="var(--ink-primary, #28194E)" stroke-opacity="0.1" stroke-width="1"/>`,
      `<text x="${x}" y="${padT + plotH + 15}" text-anchor="middle" fill="var(--ink-secondary, #4E3D72)" font-family="var(--font-mono, monospace)" font-size="10">${Math.round(t)}</text>`,
    );
  }

  // Bold dashed ΔG = 0 line
  const zeroY = yOf(0);
  const zeroLine = (zeroY >= padT && zeroY <= padT + plotH)
    ? `<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${padL + plotW}" y2="${zeroY.toFixed(1)}" stroke="var(--ink-primary, #28194E)" stroke-width="1.8" stroke-dasharray="6 4"/>
       <text x="${padL + plotW - 4}" y="${(zeroY - 5).toFixed(1)}" text-anchor="end" fill="var(--ink-primary, #28194E)" font-family="var(--font-mono, monospace)" font-size="9.5" font-weight="700">ΔG = 0</text>`
    : '';

  // Curves
  const curveParts = curves.map((curve, idx) => {
    const color = CURVE_INKS[idx % CURVE_INKS.length];
    const dash = CURVE_DASHES[idx % CURVE_DASHES.length];
    const pts = [];
    const n = Math.min(temps.length, curve.values.length);
    for (let i = 0; i < n; i += 1) {
      const val = curve.values[i];
      if (!Number.isFinite(val)) continue;
      pts.push(`${xOf(temps[i]).toFixed(1)},${yOf(val).toFixed(1)}`);
    }
    if (pts.length < 2) return '';
    const dashAttr = dash ? ` stroke-dasharray="${dash}"` : '';
    const label = curve.label || curve.formula || `Curve ${idx + 1}`;
    return `<polyline fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"${dashAttr} points="${pts.join(' ')}">
      <title>${esc(label)}</title>
    </polyline>`;
  });

  // Zero-crossing markers
  const zeroCrossParts = [];
  if (Array.isArray(data.zeroCrossings)) {
    for (const zc of data.zeroCrossings.slice(0, 6)) {
      if (!Number.isFinite(zc?.T) || zc.T < tMin || zc.T > tMax) continue;
      const cx = xOf(zc.T);
      const cy = yOf(0);
      zeroCrossParts.push(
        `<rect x="${(cx - 3.5).toFixed(1)}" y="${(cy - 3.5).toFixed(1)}" width="7" height="7" transform="rotate(45 ${cx.toFixed(1)} ${cy.toFixed(1)})" fill="var(--surface-elevated, #FBECE0)" stroke="var(--ink-primary, #28194E)" stroke-width="1.5">
          <title>${esc(zc.formula || 'Reaction')} crosses ΔG = 0 at ${fmtTemp(zc.T)}</title>
        </rect>`,
      );
    }
  }

  // Crossover dot markers with greedy collision-free label placement & leaders
  const crossParts = [];
  const placedBoxes = [];
  const labelW = 42;
  const labelH = 13;
  const overlaps = (ax, ay, bx, by) =>
    Math.abs(ax - bx) < labelW + 4 && Math.abs(ay - by) < labelH + 2;

  if (Array.isArray(data.crossovers)) {
    const valid = data.crossovers
      .slice(0, 6)
      .filter((cr) => Number.isFinite(cr?.T) && Number.isFinite(cr?.dG)
        && cr.T >= tMin && cr.T <= tMax && cr.dG >= yMin && cr.dG <= yMax)
      .map((cr) => ({ cr, cx: xOf(cr.T), cy: yOf(cr.dG) }))
      .sort((p, q) => p.cx - q.cx);

    for (const { cr, cx, cy } of valid) {
      // Try vertical offsets above and below first, then slight horizontal nudges
      const offsets = [
        [0, -13], [0, 18], [0, -28], [0, 33],
        [-28, -13], [28, -13], [-28, 18], [28, 18],
        [0, -43], [0, 48], [-44, -28], [44, -28],
      ];
      let lx = cx;
      let ly = Math.max(padT + 12, cy - 13);
      for (const [dx, dy] of offsets) {
        const candX = Math.max(padL + labelW / 2 + 2, Math.min(padL + plotW - labelW / 2 - 2, cx + dx));
        const candY = Math.max(padT + 12, Math.min(padT + plotH - 5, cy + dy));
        if (!placedBoxes.some((b) => overlaps(candX, candY - 4, b.x, b.y))) {
          lx = candX;
          ly = candY;
          break;
        }
      }
      placedBoxes.push({ x: lx, y: ly - 4 });

      const displaced = Math.hypot(lx - cx, ly - cy) > 20;
      const leader = displaced
        ? `<line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${lx.toFixed(1)}" y2="${(ly - (ly > cy ? 9 : -2)).toFixed(1)}" stroke="var(--ink-primary, #28194E)" stroke-opacity="0.45" stroke-width="0.9" stroke-dasharray="2 2"/>`
        : '';

      crossParts.push(
        leader,
        `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.0" fill="var(--surface-elevated, #FBECE0)" stroke="var(--ink-primary, #28194E)" stroke-width="1.8">
          <title>Crossover ${esc(cr.a || '')} / ${esc(cr.b || '')} at ${fmtTemp(cr.T)}</title>
        </circle>`,
        `<rect x="${(lx - 20).toFixed(1)}" y="${(ly - 9.5).toFixed(1)}" width="40" height="12.5" rx="2.5" fill="var(--surface-elevated, #FBECE0)" fill-opacity="0.92" stroke="var(--ink-primary, #28194E)" stroke-opacity="0.28" stroke-width="0.7"/>`,
        `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" fill="var(--ink-primary, #28194E)" font-family="var(--font-mono, monospace)" font-size="9" font-weight="700">${fmtTemp(cr.T)}</text>`,
      );
    }
  }

  // Vertical dashed marker at currentT
  const clampedT = Math.max(tMin, Math.min(tMax, currentT));
  const curX = xOf(clampedT);
  const badgeW = 62;
  const badgeX = Math.max(padL, Math.min(padL + plotW - badgeW, curX - badgeW / 2));
  const currentMarker = `
    <g class="ellingham-current-t">
      <line x1="${curX.toFixed(1)}" y1="${padT}" x2="${curX.toFixed(1)}" y2="${padT + plotH}" stroke="var(--accent-primary, #DF7D53)" stroke-width="1.8" stroke-dasharray="4 3"/>
      <rect x="${badgeX.toFixed(1)}" y="5" width="${badgeW}" height="17" rx="3" fill="var(--ink-primary, #28194E)"/>
      <text x="${(badgeX + badgeW / 2).toFixed(1)}" y="16.8" text-anchor="middle" fill="var(--surface-hud, #F6E2CC)" font-family="var(--font-mono, monospace)" font-size="9.5" font-weight="700">${fmtTemp(currentT)}</text>
    </g>`;

  // Inline legend strip below x-axis
  const colCount = Math.min(3, curves.length);
  const colW = plotW / colCount;
  const legendStartY = padT + plotH + 34;
  const legendParts = curves.map((curve, idx) => {
    const col = idx % colCount;
    const row = Math.floor(idx / colCount);
    const lx = padL + col * colW;
    const ly = legendStartY + row * 18;
    const color = CURVE_INKS[idx % CURVE_INKS.length];
    const dash = CURVE_DASHES[idx % CURVE_DASHES.length];
    const dashAttr = dash ? ` stroke-dasharray="${dash}"` : '';
    const rawLabel = curve.formula || curve.label || `Series ${idx + 1}`;
    const shortLabel = rawLabel.length > 26 ? `${rawLabel.slice(0, 25)}…` : rawLabel;
    return `<g>
      <line x1="${lx.toFixed(1)}" y1="${(ly - 3.5).toFixed(1)}" x2="${(lx + 18).toFixed(1)}" y2="${(ly - 3.5).toFixed(1)}" stroke="${color}" stroke-width="2.6"${dashAttr}/>
      <text x="${(lx + 24).toFixed(1)}" y="${ly.toFixed(1)}" fill="var(--ink-primary, #28194E)" font-family="var(--font-mono, monospace)" font-size="10.5">${esc(shortLabel)}</text>
    </g>`;
  });

  const clipId = `ell-clip-${width}-${height}-${curves.length}`;
  return `<svg class="ellingham-svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="Ellingham diagram of Gibbs free energy versus temperature">
  <defs>
    <clipPath id="${clipId}">
      <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}"/>
    </clipPath>
  </defs>
  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="6" fill="var(--surface-hud, #F6E2CC)" stroke="var(--ink-primary, #28194E)" stroke-width="1.5"/>
  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="var(--surface-elevated, #FBECE0)" stroke="var(--ink-primary, #28194E)" stroke-width="1.2"/>
  ${gridParts.join('\n  ')}
  ${zeroLine}
  <g clip-path="url(#${clipId})">
    ${curveParts.join('\n    ')}
  </g>
  ${zeroCrossParts.join('\n  ')}
  ${crossParts.join('\n  ')}
  ${currentMarker}
  <text x="${16}" y="${(padT + plotH / 2).toFixed(1)}" transform="rotate(-90 16 ${(padT + plotH / 2).toFixed(1)})" text-anchor="middle" fill="var(--ink-secondary, #4E3D72)" font-family="var(--font-mono, monospace)" font-size="10" font-weight="600">${esc(data.normLabel || 'ΔG (kJ/mol)')}</text>
  <text x="${(padL + plotW / 2).toFixed(1)}" y="${padT + plotH + 28}" text-anchor="middle" fill="var(--ink-secondary, #4E3D72)" font-family="var(--font-mono, monospace)" font-size="9.5">TEMPERATURE (K)</text>
  ${legendParts.join('\n  ')}
</svg>`;
}
