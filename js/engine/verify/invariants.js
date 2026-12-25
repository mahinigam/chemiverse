// js/engine/verify/invariants.js
// ============================================================================
// Tiers 1–3 Scientific Verification Invariants (Pure ES Module: Browser + Node).
//
//   • Tier 1 — Hard Physical Laws (zero tolerance, always fail)
//   • Tier 2 — Differential, Symmetry, and Phase Laws
//   • Tier 3 — Cross-Subsystem Self-Consistency & Remediation Contracts
//   • auditReactionResult(input, result) — fast (<0.5 ms) single-run audit
// ============================================================================

import { ELEMENTS_TENSOR, TENSOR_BY_SYMBOL } from '../../../data/elements_tensor.js';
import * as reactorMod from '../reactor.js';
import { parseFormula } from '../formula.js';
import { DIATOMIC, elementSpecies, finalizeSpecies } from '../species.js';
import { phaseAt } from '../physics/quantumNuance.js';
import { generateCandidates } from '../thermodynamics/candidateGenerator.js';
import { R, estimateAlloyThermo, estimateSpeciesThermo } from '../thermodynamics/energyEstimator.js';
import { sweepEllingham } from '../thermodynamics/ellingham.js';
import { alloyReport } from '../bonding/humeRothery.js';
import { parseMixInput } from '../../ui/mixParser.js';
import { encodeShareHash, decodeShareHash } from '../../ui/urlState.js';

const { react } = reactorMod;
const R_KJ = R / 1000; // 0.008314462618 kJ/(mol·K)

const FORMULA_CACHE = new Map();
function cachedParseFormula(formula) {
  let hit = FORMULA_CACHE.get(formula);
  if (hit) return hit;
  hit = parseFormula(formula);
  if (FORMULA_CACHE.size > 512) FORMULA_CACHE.clear();
  FORMULA_CACHE.set(formula, hit);
  return hit;
}

function elementAtomicity(Z) {
  if (DIATOMIC.has(Z)) return 2;
  if (Z === 15) return 4;
  if (Z === 16) return 8;
  return 1;
}

function inventoryFromInput(input) {
  const atoms = {};
  const raw = input?.elements || input?.symbols || [];
  for (const e of raw) {
    if (!e) continue;
    let sym = null;
    let formula = null;
    let moles = 1;
    if (typeof e === 'string') {
      if (TENSOR_BY_SYMBOL[e]) sym = e;
      else formula = e;
    } else if (e.symbol) {
      sym = e.symbol;
      moles = e.moles ?? 1;
    } else if (e.formula) {
      formula = e.formula;
      moles = e.moles ?? 1;
    }
    if (sym) {
      const t = TENSOR_BY_SYMBOL[sym];
      if (!t) throw new Error(`Unknown element: ${sym}`);
      const per = elementAtomicity(t.Z);
      atoms[t.Z] = (atoms[t.Z] || 0) + per * moles;
    } else if (formula) {
      const parsed = cachedParseFormula(formula);
      for (const [z, n] of Object.entries(parsed.atomCounts)) {
        atoms[z] = (atoms[z] || 0) + n * moles;
      }
    }
  }
  return atoms;
}

function productAtomCounts(p) {
  if (p.atomCounts && Object.keys(p.atomCounts).length) return p.atomCounts;
  return cachedParseFormula(p.formula).atomCounts;
}

function parseEquationSide(side) {
  const counts = {};
  const terms = side.split(' + ').map(s => s.trim()).filter(Boolean);
  for (const term of terms) {
    const m = term.match(/^(\d*)(.+)$/);
    if (!m) throw new Error(`Cannot parse equation term "${term}"`);
    const coeff = m[1] ? parseInt(m[1], 10) : 1;
    const parsed = cachedParseFormula(m[2]);
    for (const [z, n] of Object.entries(parsed.atomCounts)) {
      counts[z] = (counts[z] || 0) + coeff * n;
    }
  }
  return counts;
}

function checkGeometryFidelity(label, formula, geometry, issues) {
  if (!geometry) {
    issues.push(`${label}: missing geometry object`);
    return;
  }
  if (geometry.mode === 'none') {
    issues.push(`${label}: geometry failed (${geometry.error || 'mode=none'})`);
    return;
  }
  const atoms = geometry.atoms;
  if (!Array.isArray(atoms) || atoms.length === 0) {
    issues.push(`${label}: geometry.atoms is empty`);
    return;
  }

  // Coordinate finiteness & overlap check (d < 1e-3 Å)
  const geomCounts = {};
  for (let i = 0; i < atoms.length; i++) {
    const a = atoms[i];
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.z)) {
      issues.push(`${label}: non-finite coordinate at atom #${i} (${a.symbol || a.Z})`);
      return;
    }
    let z = a.Z;
    if (!z && a.symbol && TENSOR_BY_SYMBOL[a.symbol]) z = TENSOR_BY_SYMBOL[a.symbol].Z;
    if (!z) {
      issues.push(`${label}: atom #${i} missing valid Z/symbol`);
      return;
    }
    geomCounts[z] = (geomCounts[z] || 0) + 1;
  }

  const nAtoms = atoms.length;
  for (let i = 0; i < nAtoms; i++) {
    const ai = atoms[i];
    for (let j = i + 1; j < nAtoms; j++) {
      const aj = atoms[j];
      const dx = ai.x - aj.x;
      const dy = ai.y - aj.y;
      const dz = ai.z - aj.z;
      if (dx * dx + dy * dy + dz * dz < 1e-6) {
        issues.push(`${label}: overlapping atoms #${i}(${ai.symbol}) and #${j}(${aj.symbol}) at d < 1e-3 Å`);
        return;
      }
    }
  }

  // Bond sanity (multi-atom geometries must emit bonds; no zero-length bonds or out-of-range indices)
  if (nAtoms >= 2 && (!Array.isArray(geometry.bonds) || geometry.bonds.length === 0)) {
    issues.push(`${label}: multi-atom geometry (${nAtoms} atoms) has 0 bonds`);
    return;
  }
  if (Array.isArray(geometry.bonds)) {
    for (let b = 0; b < geometry.bonds.length; b++) {
      const bond = geometry.bonds[b];
      const i = bond[0], j = bond[1];
      if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0 || i >= nAtoms || j >= nAtoms || i === j) {
        issues.push(`${label}: invalid bond indices [${i}, ${j}]`);
        return;
      }
      const ai = atoms[i], aj = atoms[j];
      const d = Math.hypot(ai.x - aj.x, ai.y - aj.y, ai.z - aj.z);
      if (!Number.isFinite(d) || d <= 1e-3) {
        issues.push(`${label}: zero/degenerate bond length (${d}) between #${i} and #${j}`);
        return;
      }
    }
  }

  // Element set & stoichiometric ratio match against species formula
  const expected = cachedParseFormula(formula).atomCounts;
  const expectedZs = Object.keys(expected).map(Number).sort((a, b) => a - b);
  const geomZs = Object.keys(geomCounts).map(Number).sort((a, b) => a - b);

  if (expectedZs.length !== geomZs.length || expectedZs.some((z, idx) => z !== geomZs[idx])) {
    issues.push(`${label}: geometry element set [${geomZs.join(',')}] != formula [${expectedZs.join(',')}] for ${formula}`);
    return;
  }

  const ratio0 = geomCounts[expectedZs[0]] / expected[expectedZs[0]];
  for (const z of expectedZs) {
    const r = geomCounts[z] / expected[z];
    if (Math.abs(r - ratio0) > 1e-6 * Math.max(1, ratio0)) {
      issues.push(`${label}: geometry stoichiometric ratio mismatch for ${formula} (Z=${z}: ${geomCounts[z]}/${expected[z]} vs ${ratio0})`);
      return;
    }
  }
}

function checkCandidateNeutrality(c, issues) {
  if (c.charge != null && c.charge !== 0) {
    issues.push(`candidate ${c.formula}: non-zero formal charge ${c.charge}`);
    return;
  }
  if (Array.isArray(c.ions) && c.ions.length > 0 &&
      (c.kind === 'ionic' || c.kind === 'ionic-polyatomic' || c.kind === 'ternary-oxide')) {
    const netIon = c.ions.reduce((s, ion) => s + (ion.q || 0) * (ion.n || 0), 0);
    if (netIon !== 0) {
      issues.push(`candidate ${c.formula} (${c.kind}): ion charge imbalance Σq·n = ${netIon}`);
    }
  }
  if (c.kind === 'ternary-oxide' || (Array.isArray(c.oxideSites) && c.oxideSites.length > 0)) {
    const nO = c.atomCounts?.[8] ?? cachedParseFormula(c.formula).atomCounts[8] ?? 0;
    const pos = (c.oxideSites || []).reduce((s, site) => s + (site.q || 0) * (site.n || 0), 0);
    if (pos - 2 * nO !== 0) {
      issues.push(`candidate ${c.formula} (ternary-oxide): oxide charge imbalance +${pos} vs -${2 * nO}`);
    }
  }
}

/**
 * Fast Tier 1 physical-law audit on a single `react()` result.
 * Designed for both live UI badge (<0.5 ms) and Tier 5 exhaustive fuzzing.
 *
 * @param {object} input
 * @param {object} result
 * @returns {{ ok: boolean, passed: number, failed: number, issues: string[] }}
 */
export function auditReactionResult(input, result) {
  const issues = [];
  let passed = 0;

  // 1. Structural & numerical sanity
  if (!result || result.ok !== true) {
    issues.push('result.ok is not true');
    return { ok: false, passed: 0, failed: 1, issues };
  }
  const th = result.thermodynamics;
  if (!th || !Number.isFinite(th.deltaH) || !Number.isFinite(th.deltaS) || !Number.isFinite(th.deltaG)) {
    issues.push('thermodynamics has non-finite ΔH, ΔS, or ΔG');
  } else if (!Number.isFinite(th.temperature) || th.temperature <= 0 || !Number.isFinite(th.pressure) || th.pressure <= 0) {
    issues.push(`invalid T=${th.temperature} or P=${th.pressure}`);
  } else if (Number.isNaN(th.equilibriumConstant)) {
    issues.push('equilibriumConstant is NaN');
  } else {
    passed++;
  }

  for (const field of ['stagedDeltaH', 'stagedDeltaS', 'stagedDeltaG']) {
    if (th?.[field] !== undefined && !Number.isFinite(th[field])) {
      issues.push(`thermodynamics.${field} is non-finite (${th[field]})`);
    }
  }

  // Validate positive reactant & product moles
  let molesOk = true;
  for (const r of result.reactants || []) {
    if (!Number.isFinite(r.moles) || r.moles <= 0) {
      issues.push(`invalid reactant moles for ${r.formula}: ${r.moles}`);
      molesOk = false;
    }
  }
  for (const p of result.products || []) {
    if (!Number.isFinite(p.moles) || p.moles <= 0) {
      issues.push(`invalid product moles for ${p.formula}: ${p.moles}`);
      molesOk = false;
    }
  }
  if (molesOk) passed++;

  // 2. End-to-end 3-way atom conservation
  let conservationOk = true;
  try {
    const stagedAtoms = input ? inventoryFromInput(input) : (() => {
      const a = {};
      for (const r of result.reactants || []) {
        const ac = productAtomCounts(r);
        for (const [z, n] of Object.entries(ac)) a[z] = (a[z] || 0) + n * r.moles;
      }
      return a;
    })();

    const activeAtoms = {};
    const leftoverAtoms = {};
    const outAtoms = {};
    const activeProducts = [];
    for (const p of result.products || []) {
      const ac = productAtomCounts(p);
      for (const [z, n] of Object.entries(ac)) {
        const delta = n * p.moles;
        outAtoms[z] = (outAtoms[z] || 0) + delta;
        if (p.leftover) leftoverAtoms[z] = (leftoverAtoms[z] || 0) + delta;
        else activeAtoms[z] = (activeAtoms[z] || 0) + delta;
      }
      if (!p.leftover) activeProducts.push(p);
    }

    const allZ = new Set([...Object.keys(stagedAtoms), ...Object.keys(outAtoms)]);
    for (const z of allZ) {
      const sVal = stagedAtoms[z] || 0;
      const oVal = outAtoms[z] || 0;
      const tol = Math.max(1e-12, Math.max(Math.abs(sVal), Math.abs(oVal)) * 1e-7);
      const diff = Math.abs(sVal - oVal);
      if (diff > tol) {
        issues.push(`atom conservation (input vs products+leftover) failed at Z=${z}: ${sVal} vs ${oVal}`);
        conservationOk = false;
      }
    }

    if (result.inert) {
      if (activeProducts.length > 0) {
        issues.push(`inert reaction still lists ${activeProducts.length} active product(s)`);
        conservationOk = false;
      }
    } else {
      if (!result.equation || !result.equation.includes(' → ')) {
        issues.push(`active reaction missing balanced equation arrow: "${result.equation}"`);
        conservationOk = false;
      } else {
        const [lhsStr, rhsStr] = result.equation.split(' → ');
        const lhs = parseEquationSide(lhsStr);
        const rhs = parseEquationSide(rhsStr);
        const eqZs = new Set([...Object.keys(lhs), ...Object.keys(rhs)]);
        for (const z of eqZs) {
          if ((lhs[z] || 0) !== (rhs[z] || 0)) {
            issues.push(`equation LHS != RHS at Z=${z}: ${lhs[z] || 0} vs ${rhs[z] || 0} in "${result.equation}"`);
            conservationOk = false;
          }
        }
        // Check consumed == activeAtoms == (1/k)*LHS == (1/k)*RHS
        const consumed = {};
        for (const z of allZ) {
          consumed[z] = Math.max(0, (stagedAtoms[z] || 0) - (leftoverAtoms[z] || 0));
        }
        const refZ = [...eqZs].find(z => (rhs[z] || 0) > 0 && (activeAtoms[z] || 0) > 0);
        if (!refZ) {
          issues.push(`equation RHS empty or mismatched against active products in "${result.equation}"`);
          conservationOk = false;
        } else {
          const k = rhs[refZ] / activeAtoms[refZ];
          if (!Number.isFinite(k) || k <= 0) {
            issues.push(`invalid stoichiometric scale k=${k}`);
            conservationOk = false;
          } else {
            const checkZs = new Set([...eqZs, ...Object.keys(consumed), ...Object.keys(activeAtoms)]);
            for (const z of checkZs) {
              const lScaled = (lhs[z] || 0) / k;
              const rScaled = (rhs[z] || 0) / k;
              const cVal = consumed[z] || 0;
              const aVal = activeAtoms[z] || 0;
              const scaleTol = Math.max(1e-12, Math.max(cVal, aVal, lScaled) * 1e-3);
              if (Math.abs(lScaled - cVal) > scaleTol || Math.abs(rScaled - aVal) > scaleTol) {
                issues.push(`3-way equation/consumed/product mismatch at Z=${z} (LHS/k=${lScaled.toFixed(4)}, consumed=${cVal.toFixed(4)}, active=${aVal.toFixed(4)})`);
                conservationOk = false;
              }
            }
          }
        }
      }
    }
  } catch (err) {
    issues.push(`atom conservation error: ${err.message}`);
    conservationOk = false;
  }
  if (conservationOk) passed++;

  // 3. Geometry fidelity on products and primary
  const beforeGeomIssues = issues.length;
  for (const p of result.products || []) {
    checkGeometryFidelity(p.formula, p.formula, p.geometry, issues);
  }
  if (result.primary?.geometry) {
    checkGeometryFidelity(`primary(${result.primary.formula})`, result.primary.formula, result.primary.geometry, issues);
  }
  if (issues.length === beforeGeomIssues) passed++;

  // 4. Formal charge neutrality across candidates
  const beforeChargeIssues = issues.length;
  for (const c of result.candidates || []) {
    checkCandidateNeutrality(c, issues);
  }
  if (issues.length === beforeChargeIssues) passed++;

  // 5. Second Law (ΔG_rxn <= 0 unless explicitly metastable)
  if (!result.inert && th && Number.isFinite(th.deltaG)) {
    const isMetastable = Boolean(
      result.primary?.metastable
      || th.metastable
      || (result.products || []).some(p => !p.leftover && p.metastable),
    );
    if (!isMetastable && th.deltaG > 1e-6) {
      issues.push(`Second Law violation: ΔG_rxn = ${th.deltaG} > 0 without metastable flag`);
    } else {
      passed++;
    }
  } else if (result.inert) {
    passed++;
  }

  return {
    ok: issues.length === 0,
    passed,
    failed: issues.length,
    issues,
  };
}

// ============================================================================
// Tier 1 Suite
// ============================================================================
const DEFAULT_TIER1_CASES = [
  { name: 'H2O', input: { elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }], T: 298.15, P: 1 } },
  { name: 'NaCl (excess Cl2)', input: { elements: [{ symbol: 'Na', moles: 1 }, { symbol: 'Cl', moles: 1 }], T: 298.15, P: 1 } },
  { name: 'H2SO4', input: { elements: [{ symbol: 'H', moles: 1 }, { symbol: 'S', moles: 0.125 }, { symbol: 'O', moles: 2 }], T: 298.15, P: 1 } },
  { name: 'HNO3', input: { elements: [{ symbol: 'H', moles: 0.5 }, { symbol: 'N', moles: 0.5 }, { symbol: 'O', moles: 1.5 }], T: 298.15, P: 1 } },
  { name: 'H3PO4', input: { elements: [{ symbol: 'H', moles: 1.5 }, { symbol: 'P', moles: 0.25 }, { symbol: 'O', moles: 2 }], T: 298.15, P: 1 } },
  { name: 'Ca(OH)2', input: { elements: [{ symbol: 'Ca', moles: 1 }, { symbol: 'O', moles: 1 }, { symbol: 'H', moles: 1 }], T: 298.15, P: 1 } },
  { name: 'CaCO3', input: { elements: [{ symbol: 'Ca', moles: 1 }, { symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1.5 }], T: 298.15, P: 1 } },
  { name: 'NH4NO3', input: { elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1.5 }], T: 298.15, P: 1 } },
  { name: '(NH4)2SO4', input: { elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 4 }, { symbol: 'S', moles: 0.125 }, { symbol: 'O', moles: 2 }], T: 298.15, P: 1 } },
  { name: 'BaTiO3', input: { elements: [{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }], T: 298.15, P: 1 } },
  { name: 'MgAl2O4', input: { elements: [{ symbol: 'Mg', moles: 1 }, { symbol: 'Al', moles: 2 }, { symbol: 'O', moles: 2 }], T: 298.15, P: 1 } },
  { name: 'Mg2SiO4', input: { elements: [{ symbol: 'Mg', moles: 2 }, { symbol: 'Si', moles: 1 }, { symbol: 'O', moles: 2 }], T: 298.15, P: 1 } },
  { name: 'YBa2Cu3O7', input: { elements: [{ symbol: 'Y', moles: 1 }, { symbol: 'Ba', moles: 2 }, { symbol: 'Cu', moles: 3 }, { symbol: 'O', moles: 3.5 }], T: 298.15, P: 1 } },
  { name: 'CoCrFeMnNi', input: { elements: ['Co', 'Cr', 'Fe', 'Mn', 'Ni'], T: 298.15, P: 1 } },
  { name: 'Ni3Ti', input: { elements: [{ symbol: 'Ni', moles: 3 }, { symbol: 'Ti', moles: 1 }], T: 298.15, P: 1 } },
  { name: 'SnF2', input: { elements: [{ symbol: 'Sn', moles: 1 }, { symbol: 'F', moles: 1 }], T: 298.15, P: 1 } },
  { name: 'Fe2O3', input: { elements: [{ symbol: 'Fe', moles: 2 }, { symbol: 'O', moles: 1.5 }], T: 298.15, P: 1 } },
  { name: 'BiF3', input: { elements: [{ symbol: 'Bi', moles: 1 }, { symbol: 'F', moles: 1.5 }], T: 298.15, P: 1 } },
  { name: 'XeF2 (metastable 700K)', input: { elements: [{ symbol: 'Xe', moles: 1 }, { symbol: 'F', moles: 1 }], T: 700, P: 1 } },
  { name: 'Ar+F2 (inert 298K)', input: { elements: [{ symbol: 'Ar', moles: 1 }, { symbol: 'F', moles: 1 }], T: 298.15, P: 1 } },
  { name: 'Trace H + excess O2 (H:1e-6, O:1e3)', input: { elements: [{ symbol: 'H', moles: 1e-6 }, { symbol: 'O', moles: 1e3 }], T: 298.15, P: 1 } },
  { name: 'Ti HCP crystal bonds', input: { elements: ['Ti'], T: 298.15, P: 1 } },
  { name: 'Compound reactant (NH4)2SO4', input: { elements: [{ formula: '(NH4)2SO4', moles: 1 }], T: 298.15, P: 1 } },
  { name: 'Compound reactant Ca(OH)2', input: { elements: [{ formula: 'Ca(OH)2', moles: 1 }], T: 298.15, P: 1 } },
];

export function runTier1(cases = DEFAULT_TIER1_CASES) {
  const results = [];

  const conservationIssues = [];
  const geometryIssues = [];
  const chargeIssues = [];
  const secondLawIssues = [];
  const sanityIssues = [];

  for (const tc of cases) {
    let res;
    try {
      res = react(tc.input);
    } catch (err) {
      sanityIssues.push(`${tc.name}: react() threw unexpectedly: ${err.message}`);
      continue;
    }

    const audit = auditReactionResult(tc.input, res);
    for (const msg of audit.issues) {
      if (/atom conservation|equation|3-way|inert reaction/i.test(msg)) conservationIssues.push(`${tc.name}: ${msg}`);
      else if (/geometry|overlapping|bond/i.test(msg)) geometryIssues.push(`${tc.name}: ${msg}`);
      else if (/charge/i.test(msg)) chargeIssues.push(`${tc.name}: ${msg}`);
      else if (/Second Law/i.test(msg)) secondLawIssues.push(`${tc.name}: ${msg}`);
      else sanityIssues.push(`${tc.name}: ${msg}`);
    }
  }

  // Dedicated candidate-pool charge neutrality sweep
  const chargeMixes = [
    ['Ca', 'C', 'O'], ['N', 'H', 'S', 'O'], ['Ba', 'Ti', 'O'],
    ['Mg', 'Al', 'O'], ['Y', 'Ba', 'Cu', 'O'], ['Na', 'Cl'],
    ['Ca', 'F'], ['Al', 'O'], ['Sn', 'F'], ['Bi', 'F'],
  ];
  let checkedCandidates = 0;
  for (const syms of chargeMixes) {
    const tensors = syms.map(s => TENSOR_BY_SYMBOL[s]);
    const { candidates, excluded } = generateCandidates(tensors, { T: 298.15, P: 1 });
    for (const c of [...candidates, ...excluded]) {
      checkedCandidates++;
      checkCandidateNeutrality(c, chargeIssues);
    }
  }

  // Explicit invalid-domain validation checks
  const invalidInputs = [
    { label: 'T=0', input: { elements: ['Fe', 'O'], T: 0, P: 1 } },
    { label: 'T=-50', input: { elements: ['Fe', 'O'], T: -50, P: 1 } },
    { label: 'T=NaN', input: { elements: ['Fe', 'O'], T: NaN, P: 1 } },
    { label: 'P=0', input: { elements: ['Fe', 'O'], T: 298.15, P: 0 } },
    { label: 'P=-1', input: { elements: ['Fe', 'O'], T: 298.15, P: -1 } },
    { label: 'P=NaN', input: { elements: ['Fe', 'O'], T: 298.15, P: NaN } },
    { label: 'moles=0', input: { elements: [{ symbol: 'Fe', moles: 0 }], T: 298.15, P: 1 } },
    { label: 'moles=-2', input: { elements: [{ symbol: 'Fe', moles: -2 }], T: 298.15, P: 1 } },
    { label: 'moles=NaN', input: { elements: [{ symbol: 'Fe', moles: NaN }], T: 298.15, P: 1 } },
  ];
  const domainErrors = [];
  for (const inv of invalidInputs) {
    let threw = false;
    try {
      react(inv.input);
    } catch {
      threw = true;
    }
    if (!threw) domainErrors.push(`${inv.label} did not throw`);
  }

  results.push({
    id: 't1-atom-conservation',
    tier: 1,
    category: 'Atom Conservation',
    name: `End-to-end 3-way atom conservation (${cases.length} canonical reactions)`,
    status: conservationIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: conservationIssues.length === 0
      ? `All ${cases.length} reactions conserve atoms across staged input ≡ LHS ≡ RHS ≡ products + leftover.`
      : conservationIssues.slice(0, 4).join(' | '),
  });

  results.push({
    id: 't1-geometry-fidelity',
    tier: 1,
    category: 'Geometry & Structure',
    name: `Geometry element-set, stoichiometry & 3D coordinate fidelity (${cases.length} cases)`,
    status: geometryIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: geometryIssues.length === 0
      ? `All product and primary 3D geometries preserve exact element sets, stoichiometric ratios, and non-overlapping coordinates.`
      : geometryIssues.slice(0, 4).join(' | '),
  });

  results.push({
    id: 't1-charge-neutrality',
    tier: 1,
    category: 'Charge Neutrality',
    name: `Formal charge neutrality Σ q_i n_i = 0 (${checkedCandidates} candidates)`,
    status: chargeIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: chargeIssues.length === 0
      ? `All ${checkedCandidates} neutral, ionic, polyatomic, and ternary-oxide candidates satisfy Σ q_i n_i = 0.`
      : chargeIssues.slice(0, 4).join(' | '),
  });

  results.push({
    id: 't1-second-law',
    tier: 1,
    category: 'Thermodynamics',
    name: 'Second Law optimality (ΔG_rxn ≤ 0 unless metastable)',
    status: secondLawIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: secondLawIssues.length === 0
      ? 'All active reactions satisfy ΔG_rxn ≤ 0 (with kinetic metastable flag honoured on XeF2).'
      : secondLawIssues.slice(0, 4).join(' | '),
  });

  results.push({
    id: 't1-numerical-sanity',
    tier: 1,
    category: 'Numerical & Domain Sanity',
    name: 'Finite outputs, positive moles & explicit domain validation throws',
    status: sanityIssues.length === 0 && domainErrors.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: sanityIssues.length === 0 && domainErrors.length === 0
      ? `All outputs finite and positive; all ${invalidInputs.length} invalid domain inputs (T≤0, P≤0, moles≤0, NaN) throw explicitly.`
      : [...sanityIssues, ...domainErrors].slice(0, 4).join(' | '),
  });

  return results;
}

// ============================================================================
// Tier 2 Suite
// ============================================================================
function canonicalEquation(eq) {
  if (!eq || !eq.includes(' → ')) return eq;
  const [lhs, rhs] = eq.split(' → ');
  const sortSide = (s) => s.split(' + ').map(t => t.trim()).sort().join(' + ');
  return `${sortSide(lhs)} → ${sortSide(rhs)}`;
}

export function runTier2() {
  const results = [];

  // 1. Le Chatelier pressure response: ΔG(P2) - ΔG(P1) ≈ Δν_gas · R · T · ln(P2/P1)
  const pressureIssues = [];
  const pressureCases = [
    {
      label: 'N2+3H2→2NH3 (Δν=-2, 298.15K, 1→100 bar)',
      elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }],
      T: 298.15, P1: 1, P2: 100, nuGas: -2,
    },
    {
      label: 'N2+3H2→2NH3 (Δν=-2, 298.15K, 0.1→1 bar)',
      elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }],
      T: 298.15, P1: 0.1, P2: 1, nuGas: -2,
    },
    {
      label: '2C+O2→2CO (Δν=+1, 1500K, 1→10 bar)',
      elements: [{ symbol: 'C', moles: 2 }, { symbol: 'O', moles: 1 }],
      T: 1500, P1: 1, P2: 10, nuGas: +1,
    },
    {
      label: 'C+O2→CO2 (Δν=0, 298.15K, 1→50 bar)',
      elements: [{ symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1 }],
      T: 298.15, P1: 1, P2: 50, nuGas: 0,
    },
    {
      label: 'Ni+Ti→NiTi (Δν=0, 298.15K, 1→100 bar)',
      elements: [{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }],
      T: 298.15, P1: 1, P2: 100, nuGas: 0,
    },
    {
      label: '2Ba+2Ti+3O2→2BaTiO3 (Δν=-3, 1000K, 1→100 bar)',
      elements: [{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }],
      T: 1000, P1: 1, P2: 100, nuGas: -3,
    },
    {
      label: '2H2(g)+O2(g)→2H2O(l) (Δν=-3, 298.15K, 1e-7→1 bar)',
      elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }],
      T: 298.15, P1: 1e-7, P2: 1, nuGas: -3,
    },
  ];
  for (const pc of pressureCases) {
    const r1 = react({ elements: pc.elements, T: pc.T, P: pc.P1 });
    const r2 = react({ elements: pc.elements, T: pc.T, P: pc.P2 });
    if (r1.inert || r2.inert) {
      pressureIssues.push(`${pc.label}: unexpectedly inert`);
      continue;
    }
    // Use staged extensive ΔG if scaled, or per-stoichiometric-unit deltaG scaled to stoichiometric unit
    // Note: for our balanced inputs above, stoichiometric unit matches staged moles except Ba+Ti+1.5O -> 1 BaTiO3.
    const actual = r2.thermodynamics.deltaG - r1.thermodynamics.deltaG;
    const expected = pc.nuGas * R_KJ * pc.T * Math.log(pc.P2 / pc.P1);
    if (Math.abs(actual - expected) > 1e-4) {
      pressureIssues.push(`${pc.label}: ΔΔG=${actual.toFixed(5)} vs expected ${expected.toFixed(5)} kJ`);
    }
  }
  results.push({
    id: 't2-le-chatelier-pressure',
    tier: 2,
    category: 'Thermodynamics',
    name: 'Le Chatelier pressure response (Δν_gas · R · T · ln(P2/P1))',
    status: pressureIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: pressureIssues.length === 0
      ? `All ${pressureCases.length} gas-consuming, gas-producing, and gas-neutral reactions follow exact RT·ln(P2/P1) shifts.`
      : pressureIssues.join(' | '),
  });

  // 2. Gibbs–Helmholtz temperature slope: ΔG(T2) - ΔG(T1) ≈ -ΔS · (T2 - T1) / 1000
  const ghIssues = [];
  const ghCases = [
    { label: 'H2O(l) 298.15→320K', elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }], T1: 298.15, T2: 320 },
    { label: 'H2O(g) 400→450K', elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }], T1: 400, T2: 450 },
    { label: 'NaCl(s) 300→350K', elements: [{ symbol: 'Na', moles: 1 }, { symbol: 'Cl', moles: 0.5 }], T1: 300, T2: 350 },
    { label: 'NH3(g) 298.15→330K', elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }], T1: 298.15, T2: 330 },
    { label: 'XeF2(g, metastable) 700→750K', elements: [{ symbol: 'Xe', moles: 1 }, { symbol: 'F', moles: 1 }], T1: 700, T2: 750 },
  ];
  for (const gc of ghCases) {
    const r1 = react({ elements: gc.elements, T: gc.T1, P: 1 });
    const r2 = react({ elements: gc.elements, T: gc.T2, P: 1 });
    if (r1.inert || r2.inert) {
      ghIssues.push(`${gc.label}: unexpectedly inert`);
      continue;
    }
    const dG = r2.thermodynamics.deltaG - r1.thermodynamics.deltaG;
    const isShomate = r1.primary?.cpModel === 'shomate' || r2.primary?.cpModel === 'shomate';
    const avgDS = 0.5 * (r1.thermodynamics.deltaS + r2.thermodynamics.deltaS);
    const expected = -avgDS * (gc.T2 - gc.T1) / 1000;
    const tol = isShomate ? 0.01 : 1e-4;
    if (!Number.isFinite(dG) || !Number.isFinite(expected) || Math.abs(dG - expected) > tol) {
      ghIssues.push(`${gc.label}: ΔG(T2)-ΔG(T1)=${dG.toFixed(5)} vs -ΔS_avg·ΔT/1000=${expected.toFixed(5)} (tol ${tol})`);
    }
    if (!isShomate && Math.abs(r1.thermodynamics.deltaS - r2.thermodynamics.deltaS) > 1e-4) {
      ghIssues.push(`${gc.label}: ΔS changed across constant-phase interval (${r1.thermodynamics.deltaS} vs ${r2.thermodynamics.deltaS})`);
    }
  }
  results.push({
    id: 't2-gibbs-helmholtz-slope',
    tier: 2,
    category: 'Thermodynamics',
    name: 'Gibbs–Helmholtz temperature slope (including metastable XeF2)',
    status: ghIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: ghIssues.length === 0
      ? `All ${ghCases.length} constant-phase intervals (including metastable XeF2 at 700→750 K) satisfy ΔG(T2)-ΔG(T1) = -ΔS·ΔT/1000.`
      : ghIssues.join(' | '),
  });

  // 3. Permutation invariance: [A, B] ≡ [B, A]
  const permIssues = [];
  const permCases = [
    [{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }],
    [{ symbol: 'Na', moles: 1 }, { symbol: 'Cl', moles: 1 }],
    [{ symbol: 'Fe', moles: 2 }, { symbol: 'O', moles: 1.5 }],
    [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }],
    [{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }],
    ['Co', 'Cr', 'Fe', 'Mn', 'Ni'],
  ];
  for (const els of permCases) {
    const rev = [...els].reverse();
    const rA = react({ elements: els, T: 298.15, P: 1 });
    const rB = react({ elements: rev, T: 298.15, P: 1 });
    const label = els.map(e => (typeof e === 'string' ? e : e.symbol)).join('+');
    if (rA.inert !== rB.inert) {
      permIssues.push(`${label}: inert mismatch`);
      continue;
    }
    if (rA.primary?.formula !== rB.primary?.formula || rA.primary?.kind !== rB.primary?.kind) {
      permIssues.push(`${label}: primary mismatch (${rA.primary?.formula} vs ${rB.primary?.formula})`);
    }
    if (canonicalEquation(rA.equation) !== canonicalEquation(rB.equation)) {
      permIssues.push(`${label}: canonical equation mismatch ("${rA.equation}" vs "${rB.equation}")`);
    }
    if (Math.abs(rA.thermodynamics.deltaG - rB.thermodynamics.deltaG) > 1e-6 ||
        Math.abs(rA.thermodynamics.deltaH - rB.thermodynamics.deltaH) > 1e-6) {
      permIssues.push(`${label}: ΔH/ΔG mismatch`);
    }
    const pA = rA.products.map(p => `${p.formula}:${p.moles.toFixed(6)}:${!!p.leftover}`).sort().join(',');
    const pB = rB.products.map(p => `${p.formula}:${p.moles.toFixed(6)}:${!!p.leftover}`).sort().join(',');
    if (pA !== pB) {
      permIssues.push(`${label}: product list mismatch (${pA} vs ${pB})`);
    }
  }
  results.push({
    id: 't2-permutation-invariance',
    tier: 2,
    category: 'Symmetry & Invariance',
    name: 'Reactant permutation invariance ([A, B] ≡ [B, A])',
    status: permIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: permIssues.length === 0
      ? `All ${permCases.length} binary, ternary, and 5-element permutations yield identical products, primary, thermodynamics, and canonical equations.`
      : permIssues.join(' | '),
  });

  // 4. k× scaling invariance (extensive k× vs intensive invariant)
  const scaleIssues = [];
  const scaleCases = [
    { label: '2H+O', elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }], k: 2 },
    { label: 'Na+Cl (excess)', elements: [{ symbol: 'Na', moles: 1 }, { symbol: 'Cl', moles: 1 }], k: 3 },
    { label: 'Ni+Ti', elements: [{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }], k: 2.5 },
    { label: '2Fe+1.5O', elements: [{ symbol: 'Fe', moles: 2 }, { symbol: 'O', moles: 1.5 }], k: 2 },
  ];
  for (const sc of scaleCases) {
    const r1 = react({ elements: sc.elements, T: 298.15, P: 1 });
    const scaledEls = sc.elements.map(e => ({ ...e, moles: e.moles * sc.k }));
    const rk = react({ elements: scaledEls, T: 298.15, P: 1 });
    // Intensive invariants
    if (r1.equation !== rk.equation) {
      scaleIssues.push(`${sc.label}: equation changed on ${sc.k}× scaling (${r1.equation} vs ${rk.equation})`);
    }
    if (Math.abs(r1.thermodynamics.deltaG - rk.thermodynamics.deltaG) > 1e-6 ||
        Math.abs(r1.thermodynamics.deltaH - rk.thermodynamics.deltaH) > 1e-6) {
      scaleIssues.push(`${sc.label}: stoichiometric-unit ΔH/ΔG changed on ${sc.k}× scaling`);
    }
    const chi1 = r1.primary?.bonding?.deltaChi ?? 0;
    const chik = rk.primary?.bonding?.deltaChi ?? 0;
    if (Math.abs(chi1 - chik) > 1e-9) {
      scaleIssues.push(`${sc.label}: intensive Δχ changed (${chi1} vs ${chik})`);
    }
    // Extensive staged quantities & product moles
    if (typeof r1.thermodynamics.stagedDeltaG !== 'number' || typeof rk.thermodynamics.stagedDeltaG !== 'number') {
      scaleIssues.push(`${sc.label}: missing stagedDeltaH/S/G extensive fields`);
    } else {
      for (const field of ['stagedDeltaH', 'stagedDeltaS', 'stagedDeltaG']) {
        const expected = r1.thermodynamics[field] * sc.k;
        const actual = rk.thermodynamics[field];
        if (Math.abs(actual - expected) > 1e-5 * Math.max(1, Math.abs(expected))) {
          scaleIssues.push(`${sc.label}: ${field} did not scale ${sc.k}× (${actual} vs ${expected})`);
        }
      }
    }
    for (const p1 of r1.products) {
      const pk = rk.products.find(x => x.formula === p1.formula && !!x.leftover === !!p1.leftover);
      if (!pk || Math.abs(pk.moles - p1.moles * sc.k) > 1e-5 * sc.k) {
        scaleIssues.push(`${sc.label}: product ${p1.formula} moles did not scale ${sc.k}×`);
      }
    }
    // Ellingham crossover T invariance
    const e1 = sweepEllingham({ elements: sc.elements, P: 1 }, { tMin: 298, tMax: 2500, steps: 14 });
    const ek = sweepEllingham({ elements: scaledEls, P: 1 }, { tMin: 298, tMax: 2500, steps: 14 });
    if (JSON.stringify(e1.crossovers) !== JSON.stringify(ek.crossovers)) {
      scaleIssues.push(`${sc.label}: Ellingham crossovers changed on ${sc.k}× scaling`);
    }
  }
  results.push({
    id: 't2-scaling-invariance',
    tier: 2,
    category: 'Symmetry & Invariance',
    name: 'Extensive k× mole scaling & intensive invariance',
    status: scaleIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: scaleIssues.length === 0
      ? `All ${scaleCases.length} scaling tests preserve extensive k× (stagedDeltaH/S/G, product moles) and intensive invariance (Δχ, unit ΔG, equation, Ellingham T).`
      : scaleIssues.join(' | '),
  });

  // 5. 118-element phase continuity across T_m and T_b
  const phaseIssues = [];
  for (const el of ELEMENTS_TENSOR) {
    const mp = el.meltingPointK;
    const bp = el.boilingPointK;
    if (mp != null && bp != null) {
      if (mp >= bp) {
        // Sublimation case (e.g. As)
        const tLow = bp > 10 ? bp - 10 : bp * 0.5;
        const pLow = phaseAt(el, tLow);
        const pHigh = phaseAt(el, bp + 10);
        if (pLow !== 'solid' || pHigh !== 'gas') {
          phaseIssues.push(`${el.symbol}(subl mp=${mp},bp=${bp}): got ${pLow}/${pHigh}, expected solid/gas`);
        }
      } else {
        const tLow = mp > 10 ? mp - 10 : mp * 0.5;
        const pSolid = phaseAt(el, tLow);
        const pLiq = phaseAt(el, (mp + bp) / 2);
        const pGas = phaseAt(el, bp + 10);
        const pAtMp = phaseAt(el, mp);
        const pAtBp = phaseAt(el, bp);
        if (pSolid !== 'solid' || pLiq !== 'liquid' || pGas !== 'gas' || pAtMp !== 'liquid' || pAtBp !== 'gas') {
          phaseIssues.push(`${el.symbol}(mp=${mp.toFixed(1)},bp=${bp.toFixed(1)}): got [${pSolid},${pLiq},${pGas}] at boundaries [${pAtMp},${pAtBp}]`);
        }
      }
    } else if (mp != null && bp == null) {
      const tLow = mp > 10 ? mp - 10 : mp * 0.5;
      const pLow = phaseAt(el, tLow);
      const pHigh = phaseAt(el, mp + 10);
      const expectedHigh = el.stpPhase === 'gas' ? 'gas' : 'liquid';
      if (pLow !== 'solid' || pHigh !== expectedHigh) {
        phaseIssues.push(`${el.symbol}(mp=${mp},bp=null): got ${pLow}/${pHigh}, expected solid/${expectedHigh}`);
      }
    } else if (mp == null && bp != null) {
      const pHigh = phaseAt(el, bp + 10);
      if (pHigh !== 'gas') {
        phaseIssues.push(`${el.symbol}(mp=null,bp=${bp}): got ${pHigh} above bp, expected gas`);
      }
    } else {
      const p = phaseAt(el, 298.15);
      if (p !== (el.stpPhase || 'solid')) {
        phaseIssues.push(`${el.symbol}(no mp/bp): got ${p}, expected ${el.stpPhase || 'solid'}`);
      }
    }
  }
  results.push({
    id: 't2-phase-continuity-118',
    tier: 2,
    category: 'Phase Continuity',
    name: '118-element phaseAt(T) continuity across T_m, T_b, and sublimation',
    status: phaseIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: phaseIssues.length === 0
      ? 'All 118 elements transition cleanly across solid → liquid → gas (including As sublimation mp ≥ bp and missing-data fallbacks).'
      : `${phaseIssues.length} element(s) failed: ${phaseIssues.slice(0, 4).join(' | ')}`,
  });

  return results;
}

// ============================================================================
// Tier 3 Suite
// ============================================================================
export function runTier3() {
  const results = [];

  // 1. Narrative ↔ solver parity: alloyReport().deltaHmix === estimateAlloyThermo().deltaH / nAtoms
  const alloyIssues = [];
  const alloySets = [
    { syms: ['Ni', 'Ti'], counts: [1, 1] },
    { syms: ['Ti', 'Al'], counts: [1, 1] },
    { syms: ['Fe', 'Cr'], counts: [1, 1] },
    { syms: ['Ni', 'Ti'], counts: [3, 1] },
    { syms: ['Co', 'Cr', 'Fe', 'Mn', 'Ni'], counts: [1, 1, 1, 1, 1] },
  ];
  for (const a of alloySets) {
    const tensors = a.syms.map(s => TENSOR_BY_SYMBOL[s]);
    const total = a.counts.reduce((s, v) => s + v, 0);
    const fracs = a.counts.map(n => n / total);
    const atomCounts = Object.fromEntries(tensors.map((t, i) => [t.Z, a.counts[i]]));
    const sp = { kind: 'alloy', atomCounts, tensors };
    const rep = alloyReport(tensors, fracs);
    const est = estimateAlloyThermo(sp, 298.15);
    if (Math.abs(rep.deltaHmix - est.deltaH / total) > 1e-9) {
      alloyIssues.push(`${a.syms.join('')}: alloyReport.deltaHmix=${rep.deltaHmix} != estimateAlloyThermo/n=${est.deltaH / total}`);
    }
    const r = react({ elements: a.syms.map((s, i) => ({ symbol: s, moles: a.counts[i] })), T: 298.15, P: 1 });
    if (r.primary?.kind === 'alloy' && r.telemetry?.alloy) {
      const pCounts = productAtomCounts(r.primary);
      const pTotal = Object.values(pCounts).reduce((s, v) => s + v, 0);
      if (Math.abs(r.telemetry.alloy.deltaHmix - r.primary.deltaH / pTotal) > 1e-6) {
        alloyIssues.push(`${a.syms.join('')}: reactor telemetry.alloy.deltaHmix != primary.deltaH/nAtoms`);
      }
    }
  }
  results.push({
    id: 't3-alloy-report-parity',
    tier: 3,
    category: 'Subsystem Parity',
    name: 'Narrative ↔ solver parity (alloyReport.deltaHmix === estimateAlloyThermo/nAtoms)',
    status: alloyIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: alloyIssues.length === 0
      ? `All ${alloySets.length} binary and multi-component alloys match to < 1e-9 kJ/mol-atom.`
      : alloyIssues.join(' | '),
  });

  // 2. Ellingham basis & ΔG(T_i) consistency (including phase changes & metastable species)
  const ellIssues = [];
  const ellOx = sweepEllingham(
    { elements: [{ symbol: 'Fe', moles: 1 }, { symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1 }], P: 1 },
    { tMin: 298, tMax: 2500, steps: 10 },
  );
  if (ellOx.normMode !== 'per-O2' || !ellOx.unit?.includes('O₂')) {
    ellIssues.push(`Fe+C+O expected per-O2 basis, got ${ellOx.normMode} (${ellOx.unit})`);
  }
  const ellAlloy = sweepEllingham(
    { elements: [{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }], P: 1 },
    { tMin: 298, tMax: 1500, steps: 10 },
  );
  if (ellAlloy.normMode !== 'per-atom' || ellAlloy.unit !== 'kJ/mol atoms') {
    ellIssues.push(`Ni+Ti expected per-atom basis, got ${ellAlloy.normMode} (${ellAlloy.unit})`);
  }

  const ellParityCases = [
    { label: 'H+O (H2O phase transition)', elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }], P: 1, tMin: 298, tMax: 1000, steps: 8, formulas: ['H2O'] },
    { label: 'Fe+O', elements: [{ symbol: 'Fe', moles: 2 }, { symbol: 'O', moles: 1.5 }], P: 1, tMin: 298, tMax: 2000, steps: 6, formulas: ['Fe2O3', 'FeO'] },
    { label: 'Xe+F (metastable XeF2)', elements: [{ symbol: 'Xe', moles: 1 }, { symbol: 'F', moles: 1 }], P: 1, tMin: 600, tMax: 1200, steps: 5, formulas: ['XeF2'] },
    { label: 'N+H @ 100 bar', elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }], P: 100, tMin: 298, tMax: 1000, steps: 5, formulas: ['NH3'] },
  ];
  for (const ec of ellParityCases) {
    const sw = sweepEllingham({ elements: ec.elements, P: ec.P }, { tMin: ec.tMin, tMax: ec.tMax, steps: ec.steps });
    // Check start and end temperatures against react() candidate/product ΔG
    for (const idx of [0, sw.temperatures.length - 1]) {
      const Ti = sw.temperatures[idx];
      const rx = react({ elements: ec.elements, T: Ti, P: ec.P });
      for (const f of ec.formulas) {
        const curve = sw.curves.find(c => c.formula === f);
        if (!curve) continue;
        const cand = rx.candidates.find(c => c.formula === f)
          || rx.products.find(p => p.formula === f && !p.leftover);
        if (!cand || !Number.isFinite(cand.deltaG)) {
          ellIssues.push(`${ec.label} @ ${Ti}K: candidate ${f} missing from react()`);
          continue;
        }
        const expected = cand.deltaG * curve.normFactor;
        const actual = curve.values[idx];
        if (Math.abs(actual - expected) > 0.25) {
          ellIssues.push(`${ec.label} ${f} @ ${Ti.toFixed(1)}K: Ellingham=${actual.toFixed(2)} vs react=${expected.toFixed(2)} (basis=${sw.normMode})`);
        }
      }
    }
  }
  results.push({
    id: 't3-ellingham-consistency',
    tier: 3,
    category: 'Subsystem Parity',
    name: 'Ellingham basis (per-O2 / per-atom) & ΔG(T_i) parity vs react()',
    status: ellIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: ellIssues.length === 0
      ? 'Ellingham normalization and curve ΔG(T_i) match react() across phase changes (H2O l→g), high pressure, and metastable XeF2.'
      : ellIssues.join(' | '),
  });

  // 3. Species ↔ geometry routing & runner-up previewCandidateGeometry contract
  const routingIssues = [];
  const routingCases = [
    { label: 'NaCl (ionic)', elements: [{ symbol: 'Na', moles: 1 }, { symbol: 'Cl', moles: 0.5 }], kind: 'ionic' },
    { label: 'CaCO3 (ionic-polyatomic)', elements: [{ symbol: 'Ca', moles: 1 }, { symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1.5 }], kind: 'ionic-polyatomic' },
    { label: 'BaTiO3 (ternary-oxide)', elements: [{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }], kind: 'ternary-oxide' },
    { label: 'NiTi (alloy)', elements: [{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }], kind: 'alloy' },
    { label: 'GaAs (network)', elements: [{ symbol: 'Ga', moles: 1 }, { symbol: 'As', moles: 1 }], kind: 'network' },
  ];
  const crystalKinds = new Set(['ionic', 'ionic-polyatomic', 'ternary-oxide', 'alloy', 'network']);
  const previewFn = reactorMod.previewCandidateGeometry;
  if (typeof previewFn !== 'function') {
    routingIssues.push('reactor.js does not export previewCandidateGeometry(candidate, supercell)');
  }
  for (const rc of routingCases) {
    const r = react({ elements: rc.elements, T: 298.15, P: 1 });
    if (!r.primary || r.primary.kind !== rc.kind) {
      routingIssues.push(`${rc.label}: expected primary kind ${rc.kind}, got ${r.primary?.kind}`);
    } else if (r.primary.geometry?.mode !== 'crystal') {
      routingIssues.push(`${rc.label}: expected mode='crystal', got ${r.primary.geometry?.mode}`);
    }
    for (const c of r.candidates) {
      if (crystalKinds.has(c.kind)) {
        if (!c.atomCounts || !Object.keys(c.atomCounts).length) {
          routingIssues.push(`${rc.label}: candidate ${c.formula} missing atomCounts metadata`);
          break;
        }
        if (typeof previewFn === 'function') {
          const g = previewFn(c, 2);
          if (!g || g.mode !== 'crystal') {
            routingIssues.push(`${rc.label}: previewCandidateGeometry(${c.formula}) returned mode=${g?.mode}`);
            break;
          }
          checkGeometryFidelity(`preview(${c.formula})`, c.formula, g, routingIssues);
        }
      }
    }
  }

  // Explicit runner-up polyatomic-cation + polyatomic-anion candidate check: (NH4)2SO4
  {
    const nhso = react({
      elements: [
        { symbol: 'N', moles: 1 },
        { symbol: 'H', moles: 4 },
        { symbol: 'S', moles: 0.125 },
        { symbol: 'O', moles: 2 },
      ],
      T: 298.15,
      P: 1,
    });
    const amSulfate = nhso.candidates.find(c => c.formula === '(NH4)2SO4');
    if (!amSulfate) {
      routingIssues.push('N+H+S+O: candidate (NH4)2SO4 missing from result.candidates');
    } else {
      if (amSulfate.kind !== 'ionic-polyatomic') {
        routingIssues.push(`(NH4)2SO4: expected kind='ionic-polyatomic', got ${amSulfate.kind}`);
      }
      if (!amSulfate.polyatomicCation || !amSulfate.polyatomic) {
        routingIssues.push('(NH4)2SO4: missing polyatomicCation or polyatomic metadata');
      }
      if (!amSulfate.atomCounts || !Object.keys(amSulfate.atomCounts).length) {
        routingIssues.push('(NH4)2SO4: missing atomCounts metadata');
      }
      if (typeof previewFn === 'function') {
        const g = previewFn(amSulfate, 2);
        if (!g || g.mode !== 'crystal') {
          routingIssues.push(`preview((NH4)2SO4): expected mode='crystal', got ${g?.mode}`);
        } else {
          checkGeometryFidelity('preview((NH4)2SO4)', 'N2H8SO4', g, routingIssues);
        }
      }
    }
  }

  results.push({
    id: 't3-geometry-routing-and-preview',
    tier: 3,
    category: 'Geometry Routing',
    name: 'Crystal routing & runner-up previewCandidateGeometry metadata parity',
    status: routingIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: routingIssues.length === 0
      ? `All ${routingCases.length} crystal-class products plus runner-up (NH4)2SO4 route to crystal geometry with full metadata parity.`
      : routingIssues.slice(0, 4).join(' | '),
  });

  // 4. Hydrate parser laws (both parseMixInput and parseFormula)
  const parserIssues = [];
  const mixDot = parseMixInput('CuSO4.5H2O');
  const mixMid = parseMixInput('CuSO4·5H2O');
  if (!mixDot.ok || !mixMid.ok || mixDot.normalized !== mixMid.normalized) {
    parserIssues.push(`parseMixInput CuSO4.5H2O (${mixDot.normalized}) != CuSO4·5H2O (${mixMid.normalized})`);
  }
  const mixSpaced = parseMixInput('CuSO4 5H2O');
  if (mixSpaced.ok) {
    parserIssues.push('parseMixInput accepted ambiguous "CuSO4 5H2O" instead of rejecting');
  }
  const mixHemiDot = parseMixInput('CaSO4.0.5H2O');
  const mixHemiMid = parseMixInput('CaSO4·0.5H2O');
  if (!mixHemiDot.ok || !mixHemiMid.ok || mixHemiDot.normalized !== mixHemiMid.normalized) {
    parserIssues.push(`parseMixInput CaSO4.0.5H2O != CaSO4·0.5H2O`);
  }

  try {
    const fDot = parseFormula('CuSO4.5H2O');
    const fMid = parseFormula('CuSO4·5H2O');
    if (fDot.atomCounts[8] !== 9 || fMid.atomCounts[8] !== 9 || fDot.atomCounts[1] !== 10 || fMid.atomCounts[1] !== 10) {
      parserIssues.push(`parseFormula CuSO4·5H2O O/H mismatch: dot=${JSON.stringify(fDot.atomCounts)} mid=${JSON.stringify(fMid.atomCounts)}`);
    }
  } catch (err) {
    parserIssues.push(`parseFormula CuSO4 hydrate threw: ${err.message}`);
  }
  try {
    const hDot = parseFormula('CaSO4.0.5H2O');
    const hMid = parseFormula('CaSO4·0.5H2O');
    if (Math.abs((hDot.atomCounts[8] || 0) - 4.5) > 1e-9 || Math.abs((hMid.atomCounts[8] || 0) - 4.5) > 1e-9 ||
        Math.abs((hDot.atomCounts[1] || 0) - 1) > 1e-9 || Math.abs((hMid.atomCounts[1] || 0) - 1) > 1e-9) {
      parserIssues.push(`parseFormula CaSO4·0.5H2O mismatch: dot=${JSON.stringify(hDot.atomCounts)} mid=${JSON.stringify(hMid.atomCounts)}`);
    }
  } catch (err) {
    parserIssues.push(`parseFormula CaSO4·0.5H2O threw: ${err.message}`);
  }
  let fSpacedThrew = false;
  try {
    const bad = parseFormula('CuSO4 5H2O');
    parserIssues.push(`parseFormula accepted ambiguous "CuSO4 5H2O" (returned O=${bad.atomCounts[8]})`);
  } catch {
    fSpacedThrew = true;
  }
  void fSpacedThrew;

  // Fractional subscript Fe1.5TiO3 (must not misparse .5 as hydrate)
  const mixFeTi = parseMixInput('Fe1.5TiO3');
  const mapMixFeTi = mixFeTi.ok ? Object.fromEntries(mixFeTi.entries.map(e => [e.symbol, e.moles])) : {};
  if (!mixFeTi.ok || Math.abs((mapMixFeTi.Fe || 0) - 1.5) > 1e-9 || Math.abs((mapMixFeTi.Ti || 0) - 1) > 1e-9 || Math.abs((mapMixFeTi.O || 0) - 1.5) > 1e-9) {
    parserIssues.push(`parseMixInput Fe1.5TiO3 mismatch: ${JSON.stringify(mixFeTi)}`);
  }
  try {
    const fFeTi = parseFormula('Fe1.5TiO3');
    if (Math.abs((fFeTi.atomCounts[26] || 0) - 1.5) > 1e-9 || Math.abs((fFeTi.atomCounts[22] || 0) - 1) > 1e-9 || Math.abs((fFeTi.atomCounts[8] || 0) - 3) > 1e-9) {
      parserIssues.push(`parseFormula Fe1.5TiO3 mismatch: ${JSON.stringify(fFeTi.atomCounts)}`);
    }
  } catch (err) {
    parserIssues.push(`parseFormula Fe1.5TiO3 threw: ${err.message}`);
  }

  // Multi-adduct hydrate CuSO4·5H2O·2NH3 (16 H, 2 N, 9 O, 1 Cu, 1 S)
  const mixAdduct = parseMixInput('CuSO4·5H2O·2NH3');
  const mapAdduct = mixAdduct.ok ? Object.fromEntries(mixAdduct.entries.map(e => [e.symbol, e.moles])) : {};
  if (!mixAdduct.ok || Math.abs((mapAdduct.H || 0) - 8) > 1e-9 || Math.abs((mapAdduct.N || 0) - 1) > 1e-9 || Math.abs((mapAdduct.O || 0) - 4.5) > 1e-9) {
    parserIssues.push(`parseMixInput CuSO4·5H2O·2NH3 mismatch: ${JSON.stringify(mixAdduct)}`);
  }
  try {
    const fAdduct = parseFormula('CuSO4·5H2O·2NH3');
    if (fAdduct.atomCounts[1] !== 16 || fAdduct.atomCounts[7] !== 2 || fAdduct.atomCounts[8] !== 9 || fAdduct.atomCounts[29] !== 1 || fAdduct.atomCounts[16] !== 1) {
      parserIssues.push(`parseFormula CuSO4·5H2O·2NH3 mismatch: ${JSON.stringify(fAdduct.atomCounts)}`);
    }
  } catch (err) {
    parserIssues.push(`parseFormula CuSO4·5H2O·2NH3 threw: ${err.message}`);
  }

  results.push({
    id: 't3-hydrate-parser-laws',
    tier: 3,
    category: 'Parser & URL State',
    name: 'Hydrate notation parity & ambiguous-space rejection (parseMixInput + parseFormula)',
    status: parserIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: parserIssues.length === 0
      ? 'CuSO4·5H2O ≡ CuSO4.5H2O, CaSO4·0.5H2O ≡ CaSO4.0.5H2O, Fe1.5TiO3, and CuSO4·5H2O·2NH3 parse cleanly across both parsers; "CuSO4 5H2O" rejected.'
      : parserIssues.join(' | '),
  });

  // 5. URL share-hash round-trip & partial defaults
  const urlIssues = [];
  const states = [
    { staged: [['Fe', 2], ['O', 1.5]], T: 1200, logP: 1.5, supercell: 3 },
    { staged: new Map([['N', 1], ['H', 3]]), T: 700, logP: 2, supercell: 2 },
    { staged: [['Y', 1], ['Ba', 2], ['Cu', 3], ['O', 3.5]], T: 298, logP: -1.25, supercell: 4 },
  ];
  for (const st of states) {
    const hash = encodeShareHash(st);
    const decoded = decodeShareHash(hash);
    if (!decoded) {
      urlIssues.push(`decodeShareHash returned null for ${hash}`);
      continue;
    }
    const expectedPairs = st.staged instanceof Map ? [...st.staged.entries()] : st.staged;
    if (decoded.T !== st.T || decoded.logP !== st.logP || decoded.supercell !== st.supercell ||
        JSON.stringify(decoded.staged) !== JSON.stringify(expectedPairs)) {
      urlIssues.push(`round-trip mismatch for ${hash}: got ${JSON.stringify(decoded)}`);
    }
  }
  const partial = decodeShareHash('#mix=Fe:1,O:1');
  if (!partial || partial.T !== 298 || partial.logP !== 0 || partial.supercell !== 2) {
    urlIssues.push(`partial hash defaults mismatch: got ${JSON.stringify(partial)}`);
  }
  results.push({
    id: 't3-url-roundtrip-laws',
    tier: 3,
    category: 'Parser & URL State',
    name: 'Share-URL hash round-trip & partial-hash defaults (T=298, logP=0, sc=2)',
    status: urlIssues.length === 0 ? 'pass' : 'fail',
    provenance: 'law',
    detail: urlIssues.length === 0
      ? `All ${states.length} full share hashes round-trip identically; partial hashes fill T=298 K, logP=0, supercell=2.`
      : urlIssues.join(' | '),
  });

  return results;
}
