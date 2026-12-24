// engine/thermodynamics/ellingham.js
// ============================================================================
// Fast Ellingham-style ΔG(T) sweep helper for competing candidate products.
// Evaluates ΔG_f(T) = ΔH_0 - T·ΔS_0 / 1000 across [tMin, tMax] in O(C·steps)
// time (<5 ms typical), detecting pairwise crossovers and ΔG = 0 crossings.
// 100% pure ES module with zero DOM dependencies.
// ============================================================================

import { ELEMENTS_TENSOR, TENSOR_BY_SYMBOL } from '../../../data/elements_tensor.js';
import { deriveTensor } from '../physics/electronicConfig.js';
import { parseFormula } from '../formula.js';
import { generateCandidates } from './candidateGenerator.js';
import { estimateSpeciesThermo } from './energyEstimator.js';
import { speciesPhaseAt } from '../species.js';

const MAX_CURVES = 6;

function collectTensors(input) {
  const raw = input?.elements || input?.symbols || [];
  const tensorMap = new Map();
  for (const e of raw) {
    if (!e) continue;
    const sym = typeof e === 'string' ? e : e.symbol;
    const formula = typeof e === 'string' ? null : e.formula;
    if (sym && TENSOR_BY_SYMBOL[sym]) {
      const base = TENSOR_BY_SYMBOL[sym];
      tensorMap.set(base.Z, deriveTensor(base));
    } else if (formula || (typeof e === 'string' && !TENSOR_BY_SYMBOL[e])) {
      try {
        const parsed = parseFormula(formula || e);
        for (const z of Object.keys(parsed.atomCounts).map(Number)) {
          if (!tensorMap.has(z) && ELEMENTS_TENSOR[z - 1]) {
            tensorMap.set(z, deriveTensor(ELEMENTS_TENSOR[z - 1]));
          }
        }
      } catch {
        // Ignore malformed entry during sweep
      }
    }
  }
  return [...tensorMap.values()];
}

function interpolateCrossing(t0, v0, t1, v1) {
  const denom = v0 - v1;
  if (Math.abs(denom) < 1e-12) return (t0 + t1) / 2;
  const f = v0 / denom;
  return t0 + Math.max(0, Math.min(1, f)) * (t1 - t0);
}

/**
 * Compute ΔG(T) Ellingham curves for the dominant competing products of a mix.
 *
 * @param {{ elements?: Array<string|{symbol:string,moles?:number}|{formula:string,moles?:number}>, P?: number }} input
 * @param {{ tMin?: number, tMax?: number, steps?: number }} options
 * @returns {{
 *   tMin: number,
 *   tMax: number,
 *   temperatures: number[],
 *   curves: Array<{ id: string, formula: string, label: string, values: number[], deltaH0: number, deltaS0: number, source: string }>,
 *   crossovers: Array<{ T: number, a: string, b: string, dG: number }>,
 *   zeroCrossings: Array<{ T: number, formula: string }>,
 * }}
 */
export function sweepEllingham(input = {}, options = {}) {
  const tMin = Number.isFinite(options.tMin) ? options.tMin : 298;
  const tMax = Number.isFinite(options.tMax) ? options.tMax : 3000;
  const steps = Math.max(2, Math.min(200, Math.round(options.steps ?? 28)));
  const P = input?.P ?? 1;

  const temperatures = [];
  for (let i = 0; i < steps; i++) {
    temperatures.push(tMin + (i / (steps - 1)) * (tMax - tMin));
  }

  const tensors = collectTensors(input);
  if (!tensors.length) {
    return { tMin, tMax, temperatures, curves: [], crossovers: [], zeroCrossings: [] };
  }

  // Generate candidate set once at tMin (fast) and also include excluded
  // noble-gas species so their true ΔG(T) trajectory can still be plotted.
  const { candidates, excluded } = generateCandidates(tensors, { T: tMin, P });
  const pool = [...candidates, ...excluded].filter(sp => sp.kind !== 'element');

  if (!pool.length) {
    return {
      tMin, tMax, temperatures, curves: [], crossovers: [], zeroCrossings: [],
      unit: 'kJ/mol atoms', normLabel: 'ΔG (kJ/mol atoms)', normMode: 'per-atom',
    };
  }

  // Decide normalization mode: per mole of O₂ when oxides dominate and O is present;
  // otherwise per mole of total atoms so competing formulas share a fair basis.
  const hasOxygen = tensors.some(t => t.Z === 8);
  const oxidePool = pool.filter(sp => (sp.atomCounts?.[8] || 0) > 0 && Object.keys(sp.atomCounts || {}).length >= 2);
  const usePerO2 = hasOxygen && oxidePool.length >= 2 && oxidePool.length >= Math.ceil(pool.length / 2);
  const normMode = usePerO2 ? 'per-O2' : 'per-atom';
  const unit = usePerO2 ? 'kJ/mol O₂' : 'kJ/mol atoms';
  const normLabel = `ΔG (${unit})`;
  const activePool = usePerO2 ? oxidePool : pool;

  // Evaluate ΔG(T) at each temperature step using phase-consistent
  // species states so phase transitions (e.g. H2O(l) → H2O(g)) match react().
  // When multiple polymorphs share a formula (e.g. covalent vs alloy), keep the
  // lowest-ΔG polymorph so curves match the Gibbs minimizer.
  const bestByFormula = new Map();
  for (const sp of activePool) {
    const nO = sp.atomCounts?.[8] || 0;
    const nAtoms = Object.values(sp.atomCounts || {}).reduce((a, b) => a + b, 0) || 1;
    const factor = usePerO2 ? (2 / nO) : (1 / nAtoms);

    const phaseMin = speciesPhaseAt(sp, tMin);
    const spMin = sp.phase === phaseMin ? sp : { ...sp, phase: phaseMin };
    const thMin = estimateSpeciesThermo(spMin, tMin, P);
    if (!Number.isFinite(thMin.deltaH) || !Number.isFinite(thMin.deltaS)) continue;

    const values = temperatures.map((T) => {
      const ph = speciesPhaseAt(sp, T);
      const spAtT = sp.phase === ph ? sp : { ...sp, phase: ph };
      return estimateSpeciesThermo(spAtT, T, P).deltaG * factor;
    });
    if (!values.every(Number.isFinite)) continue;

    const deltaH0 = thMin.deltaH * factor;
    const deltaS0 = thMin.deltaS * factor;
    const gMin = Math.min(...values);
    const gStart = values[0];
    const gEnd = values[values.length - 1];

    const existing = bestByFormula.get(sp.formula);
    if (existing && (existing._gMin < gMin || (existing._gMin === gMin && existing._gStart <= gStart))) {
      continue;
    }

    bestByFormula.set(sp.formula, {
      id: sp.id,
      formula: sp.formula,
      label: sp.name && sp.name !== sp.formula ? `${sp.formula} (${sp.name})` : sp.formula,
      values,
      deltaH0,
      deltaS0,
      normFactor: factor,
      source: thMin.source || (thMin.estimated ? 'estimated' : 'standard formation data'),
      _gMin: gMin,
      _gStart: gStart,
      _gEnd: gEnd,
    });
  }
  const rawCurves = [...bestByFormula.values()];

  if (!rawCurves.length) {
    return {
      tMin, tMax, temperatures, curves: [], crossovers: [], zeroCrossings: [],
      unit, normLabel, normMode,
    };
  }

  // Select up to MAX_CURVES: always include the best at tMin and best at tMax,
  // then fill remaining slots with the lowest ΔG candidates overall.
  const selectedIds = new Set();
  const byStart = [...rawCurves].sort((a, b) => a._gStart - b._gStart);
  const byEnd = [...rawCurves].sort((a, b) => a._gEnd - b._gEnd);
  const byMin = [...rawCurves].sort((a, b) => a._gMin - b._gMin);

  if (byStart[0]) selectedIds.add(byStart[0].id);
  if (byEnd[0]) selectedIds.add(byEnd[0].id);
  for (const c of byMin) {
    if (selectedIds.size >= MAX_CURVES) break;
    selectedIds.add(c.id);
  }
  for (const c of byStart) {
    if (selectedIds.size >= MAX_CURVES) break;
    selectedIds.add(c.id);
  }

  const curves = byStart
    .filter(c => selectedIds.has(c.id))
    .map(({ _gMin, _gStart, _gEnd, ...rest }) => rest);

  // Detect pairwise crossovers using linear interpolation.
  const crossovers = [];
  for (let i = 0; i < curves.length; i++) {
    for (let j = i + 1; j < curves.length; j++) {
      const A = curves[i];
      const B = curves[j];
      for (let k = 0; k < steps - 1; k++) {
        const d0 = A.values[k] - B.values[k];
        const d1 = A.values[k + 1] - B.values[k + 1];
        if ((d0 < 0 && d1 > 0) || (d0 > 0 && d1 < 0)) {
          const Tcross = interpolateCrossing(temperatures[k], d0, temperatures[k + 1], d1);
          const frac = (Tcross - temperatures[k]) / (temperatures[k + 1] - temperatures[k]);
          const dG = A.values[k] + frac * (A.values[k + 1] - A.values[k]);
          if (Number.isFinite(Tcross) && Number.isFinite(dG)) {
            crossovers.push({
              T: Math.round(Tcross),
              a: A.formula,
              b: B.formula,
              dG: Number(dG.toFixed(1)),
            });
          }
          break; // Linear curves cross at most once
        }
      }
    }
  }
  crossovers.sort((x, y) => x.T - y.T);

  // Detect ΔG = 0 crossings.
  const zeroCrossings = [];
  for (const c of curves) {
    for (let k = 0; k < steps - 1; k++) {
      const v0 = c.values[k];
      const v1 = c.values[k + 1];
      if ((v0 < 0 && v1 > 0) || (v0 > 0 && v1 < 0)) {
        const Tzero = interpolateCrossing(temperatures[k], v0, temperatures[k + 1], v1);
        if (Number.isFinite(Tzero)) {
          zeroCrossings.push({ T: Math.round(Tzero), formula: c.formula });
        }
        break;
      }
    }
  }
  zeroCrossings.sort((x, y) => x.T - y.T);

  return { tMin, tMax, temperatures, curves, crossovers, zeroCrossings, unit, normLabel, normMode };
}
