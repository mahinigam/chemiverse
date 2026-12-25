// Regression suite for the first-principles reactor.
// Run with: node tests/engine.test.mjs
//
// The suite checks three things that must never regress:
//   1. Known benchmark products and geometries.
//   2. Exact atom conservation in every displayed equation.
//   3. Stability across all 118 elements and a broad binary sweep.

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { react, previewCandidateGeometry } from '../js/engine/reactor.js';
import { parseFormula } from '../js/engine/formula.js';
import { phaseAt } from '../js/engine/physics/quantumNuance.js';
import { runVerification } from '../js/engine/verify/runner.js';
import { sweepEllingham } from '../js/engine/thermodynamics/ellingham.js';
import { miedemaMixingEnthalpy, alloyReport } from '../js/engine/bonding/humeRothery.js';
import { estimateAlloyThermo, estimateSpeciesThermo, R } from '../js/engine/thermodynamics/energyEstimator.js';
import { generateCandidates } from '../js/engine/thermodynamics/candidateGenerator.js';
import { parseMixInput } from '../js/ui/mixParser.js';
import { encodeShareHash, decodeShareHash } from '../js/ui/urlState.js';
import { ELEMENTS_TENSOR, TENSOR_BY_SYMBOL } from '../data/elements_tensor.js';

let passed = 0;
const failures = [];

function check(label, fn) {
  try {
    fn();
    passed++;
  } catch (error) {
    failures.push(`${label}: ${error.message}`);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function close(actual, expected, tolerance, label) {
  assert(Number.isFinite(actual), `${label} is not finite (${actual})`);
  assert(Math.abs(actual - expected) <= tolerance,
    `${label} expected ${expected} ± ${tolerance}, got ${actual}`);
}

function run(elements, T = 298) {
  return react({ elements, T });
}

function product(result, formula) {
  return result.products.find(p => p.formula === formula && !p.leftover);
}

/** Count atoms on each side of a plain-text equation. */
function sideAtoms(side) {
  const counts = {};
  for (const term of side.split(' + ')) {
    const match = term.match(/^(\d*)(.+)$/);
    const coeff = match[1] ? parseInt(match[1], 10) : 1;
    const parsed = parseFormula(match[2]);
    for (const [z, n] of Object.entries(parsed.atomCounts)) {
      counts[z] = (counts[z] || 0) + coeff * n;
    }
  }
  return counts;
}

function assertBalanced(equation, label) {
  assert(equation.includes(' → '), `${label} has no arrow: ${equation}`);
  const [left, right] = equation.split(' → ');
  assert(!right.includes('no reaction'), `${label} unexpectedly inert: ${equation}`);
  const l = sideAtoms(left);
  const r = sideAtoms(right);
  const keys = new Set([...Object.keys(l), ...Object.keys(r)]);
  for (const z of keys) {
    assert((l[z] || 0) === (r[z] || 0),
      `${label} is not balanced for Z=${z}: ${l[z] || 0} vs ${r[z] || 0} in "${equation}"`);
  }
}

// ---------------------------------------------------------------------------
// Benchmarks
// ---------------------------------------------------------------------------
{
  const r = run([{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }]);
  check('water', () => {
    assert(r.equation === '2H2 + O2 → 2H2O', `equation was ${r.equation}`);
    assertBalanced(r.equation, 'water');
    const w = product(r, 'H2O');
    assert(w, 'water product missing');
    assert(w.kind === 'covalent', `water kind was ${w.kind}`);
    close(r.thermodynamics.deltaH, -571.6, 8, 'water ΔH');
    assert(r.thermodynamics.deltaG < 0, 'water should be spontaneous');
    assert(r.primary.geometry.shape === 'Bent', `water geometry ${r.primary.geometry.shape}`);
    close(r.primary.geometry.averageAngle, 104.5, 1.5, 'water angle');
    assert(/Polar covalent/.test(r.primary.bonding.label), `water bond ${r.primary.bonding.label}`);
  });
}

{
  const r = run([{ symbol: 'Na', moles: 1 }, { symbol: 'Cl', moles: 1 }]);
  check('sodium chloride', () => {
    assert(r.equation === '2Na + Cl2 → 2NaCl', `equation was ${r.equation}`);
    assertBalanced(r.equation, 'NaCl');
    const salt = product(r, 'NaCl');
    assert(salt && salt.kind === 'ionic', 'NaCl ionic product missing');
    assert(r.primary.geometry.lattice === 'NaCl', `NaCl lattice ${r.primary.geometry.lattice}`);
    assert(r.products.some(p => p.formula === 'Cl2' && p.leftover), 'excess Cl2 not reported as leftover');
  });
}

{
  const r = run([{ symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1 }]);
  check('titania', () => {
    assert(product(r, 'TiO2'), 'TiO2 missing');
    assertBalanced(r.equation, 'TiO2');
  });
}

{
  const r = run([{ symbol: 'Fe', moles: 2 }, { symbol: 'O', moles: 1.5 }]);
  check('hematite', () => {
    assert(product(r, 'Fe2O3'), 'Fe2O3 missing');
    assertBalanced(r.equation, 'Fe2O3');
  });
}

{
  const r = run([{ symbol: 'Ca', moles: 1 }, { symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1.5 }]);
  check('calcite', () => {
    const salt = product(r, 'CaCO3');
    assert(salt, 'CaCO3 missing');
    assert(salt.kind === 'ionic-polyatomic', `CaCO3 kind ${salt.kind}`);
    assertBalanced(r.equation, 'CaCO3');
  });
}

{
  const r = run([{ symbol: 'H', moles: 1 }, { symbol: 'S', moles: 0.125 }, { symbol: 'O', moles: 2 }]);
  check('sulfuric acid', () => {
    assert(product(r, 'H2SO4'), 'H2SO4 missing');
    assert(r.primary.geometry.mode === 'molecule', `H2SO4 mode ${r.primary.geometry.mode}`);
    assertBalanced(r.equation, 'H2SO4');
  });
}

{
  const r = run([{ symbol: 'N', moles: 0.5 }, { symbol: 'H', moles: 1.5 }]);
  check('ammonia', () => {
    assert(product(r, 'NH3'), 'NH3 missing');
    assert(r.primary.geometry.shape === 'Trigonal pyramidal', `NH3 geometry ${r.primary.geometry.shape}`);
    close(r.primary.geometry.averageAngle, 107, 1.5, 'NH3 angle');
    assertBalanced(r.equation, 'NH3');
  });
}

{
  const r = run([{ symbol: 'C', moles: 1 }, { symbol: 'H', moles: 2 }]);
  check('methane', () => {
    assert(product(r, 'CH4'), 'CH4 missing');
    assert(r.primary.geometry.shape === 'Tetrahedral', `CH4 geometry ${r.primary.geometry.shape}`);
    close(r.primary.geometry.averageAngle, 109.47, 1.2, 'CH4 angle');
    assertBalanced(r.equation, 'CH4');
  });
}

{
  const r = run([{ symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1 }]);
  check('carbon dioxide', () => {
    assert(product(r, 'CO2'), 'CO2 missing');
    assert(r.primary.geometry.shape === 'Linear', `CO2 geometry ${r.primary.geometry.shape}`);
    close(r.primary.geometry.averageAngle, 180, 1, 'CO2 angle');
    assertBalanced(r.equation, 'CO2');
  });
}

{
  const r = run([{ symbol: 'Xe', moles: 1 }, { symbol: 'F', moles: 1 }], 298);
  check('xenon inert at 298 K', () => {
    assert(r.inert, 'Xe/F2 should be inert at 298 K');
    assert(r.equation.includes('no reaction'), `equation was ${r.equation}`);
    assert(!product(r, 'XeF2'), 'XeF2 should be kinetically excluded at 298 K');
    assert(r.excluded.some(e => e.formula === 'XeF2'), 'XeF2 exclusion not reported');
  });
}

{
  const r = run([{ symbol: 'Xe', moles: 1 }, { symbol: 'F', moles: 1 }], 700);
  check('xenon difluoride at 700 K', () => {
    const xe = product(r, 'XeF2');
    assert(xe, 'XeF2 missing at 700 K');
    assert(r.primary.geometry.shape === 'Linear', `XeF2 geometry ${r.primary.geometry.shape}`);
    assert(/Polar covalent/.test(r.primary.bonding.label), `XeF2 bond ${r.primary.bonding.label}`);
    close(r.primary.geometry.averageAngle, 180, 1, 'XeF2 angle');
    assertBalanced(r.equation, 'XeF2');
  });
}

{
  const r = run([{ symbol: 'Ar', moles: 1 }, { symbol: 'F', moles: 1 }], 298);
  check('argon inert', () => {
    assert(r.inert, 'Ar/F2 should be inert');
    assert(r.equation === 'Ar + F2 → no reaction', `equation was ${r.equation}`);
  });
}

{
  const r = run(['Co', 'Cr', 'Fe', 'Mn', 'Ni']);
  check('Cantor alloy', () => {
    assert(r.primary.kind === 'alloy', `Cantor kind ${r.primary.kind}`);
    assert(r.primary.geometry.mode === 'crystal', `Cantor mode ${r.primary.geometry.mode}`);
    assertBalanced(r.equation, 'Cantor');
  });
}

{
  const r = run([{ symbol: 'Fe', moles: 1 }, { symbol: 'Cr', moles: 1 }, { symbol: 'Ni', moles: 1 }, { symbol: 'C', moles: 0.1 }]);
  check('stainless steel', () => {
    assert(r.primary.kind === 'alloy', `steel kind ${r.primary.kind}`);
    assertBalanced(r.equation, 'steel');
  });
}

{
  const r = run([{ symbol: 'Ga', moles: 1 }, { symbol: 'As', moles: 1 }]);
  check('gallium arsenide', () => {
    const gaas = product(r, 'GaAs');
    assert(gaas && gaas.kind === 'network', 'GaAs network product missing');
    assert(r.primary.geometry.lattice === 'zincblende', `GaAs lattice ${r.primary.geometry.lattice}`);
    assert(r.primary.geometry.coordination === 4, `GaAs coordination ${r.primary.geometry.coordination}`);
    assertBalanced(r.equation, 'GaAs');
  });
}

{
  const r = run([{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }]);
  check('nitinol', () => {
    assert(r.primary.kind === 'alloy', `NiTi kind ${r.primary.kind}`);
    assert(r.primary.geometry.lattice === 'B2', `NiTi lattice ${r.primary.geometry.lattice}`);
    assert(r.equation === 'Ni + Ti → NiTi', `equation was ${r.equation}`);
  });
}

{
  const r = run(['Na']);
  check('sodium metal', () => {
    assert(r.primary.geometry.lattice === 'BCC', `Na lattice ${r.primary.geometry.lattice}`);
  });
}

{
  const r = run([{ symbol: 'H', moles: 1 }, { symbol: 'Cl', moles: 1 }]);
  check('hydrogen chloride', () => {
    assert(product(r, 'HCl'), 'HCl missing');
    assert(r.primary.kind === 'covalent', `HCl kind ${r.primary.kind}`);
    assertBalanced(r.equation, 'HCl');
  });
}

{
  const r = run([{ symbol: 'H', moles: 4 }, { symbol: 'O', moles: 1 }]);
  check('excess reactant equation', () => {
    assert(r.equation === '2H2 + O2 → 2H2O', `excess equation was ${r.equation}`);
    assert(r.products.some(p => p.formula === 'H2' && p.leftover), 'excess H2 not reported');
    assertBalanced(r.equation, 'excess H2O');
  });
}

// ---------------------------------------------------------------------------
// Conservation sweep: every element alone, plus a deterministic binary sample.
// ---------------------------------------------------------------------------
const symbols = ELEMENTS_TENSOR.map(t => t.symbol);

check('all 118 elements in isolation', () => {
  for (const symbol of symbols) {
    for (const T of [298, 1800]) {
      const r = react({ elements: [{ symbol, moles: 1 }], T });
      assert(r.ok && typeof r.equation === 'string' && r.equation.length > 0, `${symbol}@${T} returned no equation`);
      assert(Number.isFinite(r.thermodynamics.deltaH), `${symbol}@${T} has non-finite ΔH`);
      assert(Number.isFinite(r.thermodynamics.deltaG), `${symbol}@${T} has non-finite ΔG`);
      if (!r.inert) assertBalanced(r.equation, `${symbol}@${T}`);
    }
  }
});

check('binary conservation sweep', () => {
  let seed = 0x9e3779b9;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const pairs = [];
  for (let i = 0; i < symbols.length; i++) {
    for (let j = i + 1; j < symbols.length; j++) pairs.push([symbols[i], symbols[j]]);
  }
  // Deterministic shuffle, then a representative 600-pair sample.
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  for (const [a, b] of pairs.slice(0, 600)) {
    const r = react({ elements: [{ symbol: a, moles: 1 }, { symbol: b, moles: 1 }], T: 298 });
    assert(r.ok, `${a}+${b} failed`);
    assert(Number.isFinite(r.thermodynamics.deltaG), `${a}+${b} has non-finite ΔG`);
    if (!r.inert) assertBalanced(r.equation, `${a}+${b}`);
  }
});

check('Miedema intermetallics (U-Fe, Ni-Ti, Ti-Al, Cs-Fe)', () => {
  const ufe = run([{ symbol: 'U', moles: 1 }, { symbol: 'Fe', moles: 1 }]);
  assert(!ufe.inert, 'U-Fe should form an intermetallic with Miedema stabilization');
  assert(ufe.primary && ufe.primary.kind === 'alloy', `U-Fe kind was ${ufe.primary?.kind}`);
  assert(ufe.thermodynamics.deltaH < 0, `U-Fe ΔH should be negative, got ${ufe.thermodynamics.deltaH}`);
  assertBalanced(ufe.equation, 'U-Fe');

  const niti = run([{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }]);
  assert(niti.thermodynamics.deltaH < 0, `Ni-Ti ΔH should be negative, got ${niti.thermodynamics.deltaH}`);

  const tial = run([{ symbol: 'Ti', moles: 1 }, { symbol: 'Al', moles: 1 }]);
  assert(tial.thermodynamics.deltaH < 0, `Ti-Al ΔH should be negative, got ${tial.thermodynamics.deltaH}`);

  const dH_csfe = miedemaMixingEnthalpy(TENSOR_BY_SYMBOL.Cs, TENSOR_BY_SYMBOL.Fe, 0.5);
  assert(dH_csfe > 0, `Cs-Fe mixing enthalpy should be positive (immiscible), got ${dH_csfe}`);
  const csfe = run([{ symbol: 'Cs', moles: 1 }, { symbol: 'Fe', moles: 1 }]);
  assert(csfe.inert, `Cs-Fe should stay immiscible/inert, got ${csfe.equation}`);
});

check('ternary oxides generation, provenance, and conservation', () => {
  const cases = [
    ['BaTiO3', [{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }]],
    ['CaTiO3', [{ symbol: 'Ca', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }]],
    ['SrTiO3', [{ symbol: 'Sr', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }]],
    ['MgAl2O4', [{ symbol: 'Mg', moles: 1 }, { symbol: 'Al', moles: 2 }, { symbol: 'O', moles: 2 }]],
    ['CoFe2O4', [{ symbol: 'Co', moles: 1 }, { symbol: 'Fe', moles: 2 }, { symbol: 'O', moles: 2 }]],
    ['MgSiO3', [{ symbol: 'Mg', moles: 1 }, { symbol: 'Si', moles: 1 }, { symbol: 'O', moles: 1.5 }]],
    ['YBa2Cu3O7', [{ symbol: 'Y', moles: 1 }, { symbol: 'Ba', moles: 2 }, { symbol: 'Cu', moles: 3 }, { symbol: 'O', moles: 3.5 }]],
  ];
  for (const [expected, els] of cases) {
    const r = run(els);
    const p = product(r, expected);
    assert(p, `${expected} missing (got ${r.equation})`);
    assert(p.kind === 'ternary-oxide', `${expected} kind was ${p.kind}`);
    assert(p.estimated === true, `${expected} should be marked estimated`);
    assertBalanced(r.equation, expected);
  }
  const bazro = run([{ symbol: 'Ba', moles: 1 }, { symbol: 'Zr', moles: 1 }, { symbol: 'O', moles: 1.5 }]);
  assert(bazro.candidates.some(c => c.formula === 'BaZrO3'), 'BaZrO3 candidate should be generated');
  assertBalanced(bazro.equation, 'BaZrO3');
});

check('sweepEllingham shape, finiteness, speed, and crossovers', () => {
  const t0 = performance.now();
  const data = sweepEllingham(
    { elements: [{ symbol: 'Fe', moles: 1 }, { symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1 }], P: 1 },
    { tMin: 298, tMax: 3000, steps: 28 },
  );
  const dt = performance.now() - t0;
  assert(dt < 50, `sweepEllingham took too long (${dt.toFixed(1)} ms)`);
  assert(data.tMin === 298 && data.tMax === 3000, 'tMin/tMax mismatch');
  assert(Array.isArray(data.temperatures) && data.temperatures.length === 28, 'temperatures length mismatch');
  assert(Array.isArray(data.curves) && data.curves.length >= 2, 'expected at least 2 curves');
  for (const c of data.curves) {
    assert(c.id && c.formula && c.label && c.source, `curve metadata missing for ${c.formula}`);
    assert(Array.isArray(c.values) && c.values.length === 28, `curve values length mismatch for ${c.formula}`);
    assert(c.values.every(Number.isFinite), `curve has non-finite values for ${c.formula}`);
    assert(Number.isFinite(c.deltaH0) && Number.isFinite(c.deltaS0), `deltaH0/deltaS0 not finite for ${c.formula}`);
  }
  assert(Array.isArray(data.crossovers) && data.crossovers.length >= 1, 'expected at least 1 crossover in Fe+C+O');
  for (const x of data.crossovers) {
    assert(Number.isFinite(x.T) && Number.isFinite(x.dG), 'crossover values must be finite');
    assert(x.a && x.b && x.a !== x.b, 'crossover must reference distinct curves');
  }
  assert(Array.isArray(data.zeroCrossings), 'zeroCrossings must be an array');
});

check('pressure effect on Haber–Bosch ΔG (Le Chatelier)', () => {
  // At 298 K, NH3 is spontaneous at 0.1, 1, and 100 bar so ΔG_rxn shifts cleanly.
  const T = 298;
  const rLow = react({ elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }], T, P: 0.1 });
  const rStd = react({ elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }], T, P: 1 });
  const rHigh = react({ elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }], T, P: 100 });
  assert(!rLow.inert && !rStd.inert && !rHigh.inert, 'NH3 should form at 298 K across 0.1–100 bar');
  assert(rLow.thermodynamics.deltaG > rStd.thermodynamics.deltaG,
    `Expected ΔG(0.1 bar) > ΔG(1 bar), got ${rLow.thermodynamics.deltaG} vs ${rStd.thermodynamics.deltaG}`);
  assert(rHigh.thermodynamics.deltaG < rStd.thermodynamics.deltaG,
    `Expected ΔG(100 bar) < ΔG(1 bar), got ${rHigh.thermodynamics.deltaG} vs ${rStd.thermodynamics.deltaG}`);
  // For N2 + 3H2 -> 2NH3 (Δν_gas = -2), ΔG(P) - ΔG(1) = -2 * R * T * ln(P)
  const expectedShift100 = -2 * (R / 1000) * T * Math.log(100);
  close(rHigh.thermodynamics.deltaG - rStd.thermodynamics.deltaG, expectedShift100, 1e-4,
    'Haber-Bosch ΔG shift at 100 bar');

  // At 700 K (industrial Haber–Bosch with NIST-JANAF Shomate ΔCp(T)), high P (200 bar) rescues NH3!
  const hb1 = react({ elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }], T: 700, P: 1 });
  const hb200 = react({ elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }], T: 700, P: 200 });
  assert(hb1.inert, 'At 700 K and 1 bar, NH3 formation should be unfavored (inert)');
  assert(!hb200.inert && product(hb200, 'NH3'), 'At 700 K and 200 bar, pressure should rescue NH3 formation');
  assert(hb200.thermodynamics.deltaG < 0, `Expected spontaneous ΔG < 0 at 700 K, 200 bar, got ${hb200.thermodynamics.deltaG}`);

  // sweepEllingham should also reflect pressure changes for gas reactions.
  const ellLow = sweepEllingham({ elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }], P: 0.1 }, { tMin: 298, tMax: 1000, steps: 10 });
  const ellHigh = sweepEllingham({ elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }], P: 100 }, { tMin: 298, tMax: 1000, steps: 10 });
  const cLow = ellLow.curves.find(c => c.formula === 'NH3');
  const cHigh = ellHigh.curves.find(c => c.formula === 'NH3');
  assert(cLow && cHigh, 'NH3 curve missing from Ellingham sweep');
  assert(cHigh.values[0] < cLow.values[0], 'NH3 ΔG(T) should shift lower at higher P');
});

check('alloyReport.deltaHmix matches estimateAlloyThermo.deltaH / totalAtoms', () => {
  for (const [aSym, bSym] of [['Ni', 'Ti'], ['Ti', 'Al'], ['Fe', 'Cr']]) {
    const A = TENSOR_BY_SYMBOL[aSym];
    const B = TENSOR_BY_SYMBOL[bSym];
    const sp = {
      kind: 'alloy',
      atomCounts: { [A.Z]: 1, [B.Z]: 1 },
      tensors: [A, B],
    };
    const rep = alloyReport([A, B], [0.5, 0.5]);
    const est = estimateAlloyThermo(sp, 298.15);
    close(rep.deltaHmix, est.deltaH / 2, 1e-9, `${aSym}${bSym} alloy enthalpy consistency`);
  }
});

check('Ellingham normalization (O₂ for oxides, per-atom otherwise)', () => {
  const ox = sweepEllingham(
    { elements: [{ symbol: 'Fe', moles: 1 }, { symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1 }], P: 1 },
    { tMin: 298, tMax: 3000, steps: 28 },
  );
  assert(ox.normMode === 'per-O2', `Expected per-O2 mode for Fe+C+O, got ${ox.normMode}`);
  assert(typeof ox.unit === 'string' && ox.unit.includes('O₂'), `Expected O₂ unit, got ${ox.unit}`);
  assert(typeof ox.normLabel === 'string' && ox.normLabel.includes('O₂'), `Expected O₂ normLabel, got ${ox.normLabel}`);
  // CO has 1 O -> factor 2, CO2 has 2 O -> factor 1, Fe2O3 has 3 O -> factor 2/3
  const co = ox.curves.find(c => c.formula === 'CO');
  const co2 = ox.curves.find(c => c.formula === 'CO2');
  const fe2o3 = ox.curves.find(c => c.formula === 'Fe2O3');
  if (co) close(co.normFactor, 2, 1e-9, 'CO normFactor');
  if (co2) close(co2.normFactor, 1, 1e-9, 'CO2 normFactor');
  if (fe2o3) close(fe2o3.normFactor, 2 / 3, 1e-9, 'Fe2O3 normFactor');

  const alloy = sweepEllingham(
    { elements: [{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }], P: 1 },
    { tMin: 298, tMax: 1500, steps: 10 },
  );
  assert(alloy.normMode === 'per-atom', `Expected per-atom mode for Ni+Ti, got ${alloy.normMode}`);
  assert(alloy.unit === 'kJ/mol atoms', `Expected kJ/mol atoms unit, got ${alloy.unit}`);
});

check('ternary oxide crystal routing and YBa2Cu3O7 formal charge balance', () => {
  const bto = run([{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }]);
  assert(bto.primary?.formula === 'BaTiO3', `Expected BaTiO3 primary, got ${bto.primary?.formula}`);
  assert(bto.primary.geometry.mode === 'crystal', `Expected crystal mode for BaTiO3, got ${bto.primary.geometry.mode}`);
  assert(bto.primary.geometry.atoms.length > 0, 'BaTiO3 crystal should have atoms');

  // Gas-phase O2 pressure term must shift ternary oxide ΔG_f (Δν_gas = -1.5 for BaTiO3)
  const btoLow = react({ elements: [{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }], T: 1000, P: 1 });
  const btoHigh = react({ elements: [{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }], T: 1000, P: 100 });
  assert(btoHigh.primary.deltaG < btoLow.primary.deltaG,
    `BaTiO3 ΔG should decrease at higher O2 pressure (${btoLow.primary.deltaG} -> ${btoHigh.primary.deltaG})`);

  const ybco = run([{ symbol: 'Y', moles: 1 }, { symbol: 'Ba', moles: 2 }, { symbol: 'Cu', moles: 3 }, { symbol: 'O', moles: 3.5 }]);
  assert(ybco.primary?.formula === 'YBa2Cu3O7', `Expected YBa2Cu3O7 primary, got ${ybco.primary?.formula}`);
  assert(ybco.primary.geometry.mode === 'crystal', `Expected crystal mode for YBa2Cu3O7, got ${ybco.primary.geometry.mode}`);
  assert(ybco.primary.geometry.atoms.length > 0, 'YBa2Cu3O7 crystal should have atoms');

  const { candidates } = generateCandidates(
    [TENSOR_BY_SYMBOL.Y, TENSOR_BY_SYMBOL.Ba, TENSOR_BY_SYMBOL.Cu, TENSOR_BY_SYMBOL.O],
    { T: 298, P: 1 },
  );
  const ybcoCand = candidates.find(c => c.formula === 'YBa2Cu3O7');
  assert(ybcoCand, 'YBa2Cu3O7 candidate missing');
  const posCharge = ybcoCand.oxideSites.reduce((sum, s) => sum + s.q * s.n, 0);
  const negCharge = (ybcoCand.atomCounts[8] || 0) * -2;
  assert(posCharge + negCharge === 0,
    `YBa2Cu3O7 net formal charge must be 0, got +${posCharge} + (${negCharge}) = ${posCharge + negCharge}`);
});

check('mixParser hydrate notation and ambiguous space handling', () => {
  const dot = parseMixInput('CuSO4.5H2O');
  const mid = parseMixInput('CuSO4·5H2O');
  assert(dot.ok && mid.ok, 'Both hydrate notations should parse cleanly');
  assert(dot.normalized === mid.normalized,
    `CuSO4.5H2O (${dot.normalized}) should match CuSO4·5H2O (${mid.normalized})`);
  const mapOf = (res) => Object.fromEntries(res.entries.map(e => [e.symbol, e.moles]));
  const dm = mapOf(dot);
  close(dm.O, 4.5, 1e-9, 'CuSO4.5H2O O moles');
  close(dm.H, 5, 1e-9, 'CuSO4.5H2O H moles');

  const spaced = parseMixInput('CuSO4 5H2O');
  assert(!spaced.ok, `CuSO4 5H2O should be rejected as ambiguous, got ${JSON.stringify(spaced)}`);

  const hemiDot = parseMixInput('CaSO4.0.5H2O');
  const hemiMid = parseMixInput('CaSO4·0.5H2O');
  assert(hemiDot.ok && hemiMid.ok, 'Both hemihydrate notations should parse cleanly');
  assert(hemiDot.normalized === hemiMid.normalized,
    `CaSO4.0.5H2O (${hemiDot.normalized}) should match CaSO4·0.5H2O (${hemiMid.normalized})`);

  const frac = parseMixInput('Fe0.5O1.5');
  assert(frac.ok, 'Fractional subscript Fe0.5O1.5 should still parse');
  const fm = mapOf(frac);
  close(fm.Fe, 0.5, 1e-9, 'Fe0.5O1.5 Fe moles');
  close(fm.O, 0.75, 1e-9, 'Fe0.5O1.5 O moles');
});

check('urlState decodeShareHash defaults for missing params', () => {
  const d = decodeShareHash('#mix=Fe:1,O:1');
  assert(d && Array.isArray(d.staged) && d.staged.length === 2, 'Expected valid decoded mix');
  assert(d.T === 298, `Expected default T=298, got ${d.T}`);
  assert(d.logP === 0, `Expected default logP=0, got ${d.logP}`);
  assert(d.supercell === 2, `Expected default supercell=2, got ${d.supercell}`);

  const explicit = decodeShareHash('#mix=N:1,H:3&T=700&P=2&sc=3');
  assert(explicit.T === 700 && explicit.logP === 2 && explicit.supercell === 3,
    `Explicit params should be preserved, got ${JSON.stringify(explicit)}`);
});

// ---------------------------------------------------------------------------
// 5-Tier Verification & Remediation Acceptance/Regression Checks
// ---------------------------------------------------------------------------
function minPairDistance(atoms) {
  let minD = Infinity;
  for (let i = 0; i < atoms.length; i++) {
    for (let j = i + 1; j < atoms.length; j++) {
      const d = Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y, atoms[i].z - atoms[j].z);
      if (d < minD) minD = d;
    }
  }
  return minD;
}

function assertGeometryStoichAndSeparation(geometry, expectedFormula, label, minSep = 0.4) {
  assert(geometry && Array.isArray(geometry.atoms) && geometry.atoms.length > 0,
    `${label}: geometry.atoms missing or empty`);
  const expected = parseFormula(expectedFormula).atomCounts;
  const geomCounts = {};
  for (const a of geometry.atoms) {
    assert(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z),
      `${label}: non-finite atom coordinate`);
    const z = a.Z || TENSOR_BY_SYMBOL[a.symbol]?.Z;
    assert(z, `${label}: atom missing Z/symbol`);
    geomCounts[z] = (geomCounts[z] || 0) + 1;
  }
  const expKeys = Object.keys(expected).map(Number).sort((a, b) => a - b);
  const gotKeys = Object.keys(geomCounts).map(Number).sort((a, b) => a - b);
  assert(expKeys.length === gotKeys.length && expKeys.every((z, i) => z === gotKeys[i]),
    `${label}: element set mismatch (expected [${expKeys}], got [${gotKeys}])`);
  const k = geomCounts[expKeys[0]] / expected[expKeys[0]];
  assert(k > 0, `${label}: invalid stoichiometric scale`);
  for (const z of expKeys) {
    close(geomCounts[z] / expected[z], k, 1e-6, `${label}: stoichiometry ratio for Z=${z}`);
  }
  const minD = minPairDistance(geometry.atoms);
  assert(minD > minSep, `${label}: min interatomic distance ${minD.toFixed(3)} Å <= ${minSep} Å`);
}

check('Tier 1 geometry & formula parity (H2SO4, Ca(OH)2, CaCO3, CoCrFeMnNi, Ni3Ti, Mg2SiO4)', () => {
  const cases = [
    ['H2SO4', [{ symbol: 'H', moles: 1 }, { symbol: 'S', moles: 0.125 }, { symbol: 'O', moles: 2 }], 0.4],
    ['Ca(OH)2', [{ symbol: 'Ca', moles: 1 }, { symbol: 'O', moles: 1 }, { symbol: 'H', moles: 1 }], 0.4],
    ['CaCO3', [{ symbol: 'Ca', moles: 1 }, { symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1.5 }], 0.4],
    ['CoCrFeMnNi', ['Co', 'Cr', 'Fe', 'Mn', 'Ni'], 0.4],
    ['Ni3Ti', [{ symbol: 'Ni', moles: 3 }, { symbol: 'Ti', moles: 1 }], 0.4],
    ['Mg2SiO4', [{ symbol: 'Mg', moles: 2 }, { symbol: 'Si', moles: 1 }, { symbol: 'O', moles: 2 }], 1.0],
  ];
  for (const [formula, elements, minSep] of cases) {
    const res = run(elements);
    const p = product(res, formula);
    assert(p, `${formula} missing from products (${res.equation})`);
    assertGeometryStoichAndSeparation(p.geometry, formula, formula, minSep);
  }
});

check('parseFormula & parseMixInput hydrate equivalence and space rejection', () => {
  let threw = false;
  try {
    parseFormula('CuSO4 5H2O');
  } catch {
    threw = true;
  }
  assert(threw, 'parseFormula("CuSO4 5H2O") must throw instead of silently returning 46 O');
  const mixSpace = parseMixInput('CuSO4 5H2O');
  assert(!mixSpace.ok, 'parseMixInput("CuSO4 5H2O") must reject explicitly');

  for (const [mid, dot] of [
    ['CuSO4·5H2O', 'CuSO4.5H2O'],
    ['CaSO4·0.5H2O', 'CaSO4.0.5H2O'],
  ]) {
    const fMid = parseFormula(mid);
    const fDot = parseFormula(dot);
    assert(fMid.formula === fDot.formula, `parseFormula(${mid}) !== parseFormula(${dot})`);
    assert(JSON.stringify(fMid.atomCounts) === JSON.stringify(fDot.atomCounts),
      `parseFormula atomCounts mismatch for ${mid} vs ${dot}`);

    const mMid = parseMixInput(mid);
    const mDot = parseMixInput(dot);
    assert(mMid.ok && mDot.ok, `parseMixInput should accept both ${mid} and ${dot}`);
    assert(mMid.normalized === mDot.normalized,
      `parseMixInput(${mid}) (${mMid.normalized}) !== parseMixInput(${dot}) (${mDot.normalized})`);
  }
});

check('excess reactant scale fix, elemental Mg/Ca zero thermo, and domain validation', () => {
  const exact = react({ elements: [{ symbol: 'Na', moles: 2 }, { symbol: 'Cl', moles: 1 }] });
  const excess = react({ elements: [{ symbol: 'Na', moles: 2 }, { symbol: 'Cl', moles: 1.5 }] });
  assert(exact.equation === excess.equation, `equation mismatch: ${exact.equation} vs ${excess.equation}`);
  close(excess.thermodynamics.deltaH, exact.thermodynamics.deltaH, 1e-9, 'excess Cl deltaH parity');
  close(excess.thermodynamics.deltaG, exact.thermodynamics.deltaG, 1e-9, 'excess Cl deltaG parity');
  assert(excess.products.some(p => p.formula === 'Cl2' && p.leftover), 'excess Cl2 leftover missing');

  for (const sym of ['Mg', 'Ca']) {
    const el = react({ elements: [sym] });
    assert(el.thermodynamics.deltaH === 0, `${sym} deltaH should be 0, got ${el.thermodynamics.deltaH}`);
    assert(el.thermodynamics.deltaG === 0, `${sym} deltaG should be 0, got ${el.thermodynamics.deltaG}`);
    assert(el.thermodynamics.stagedDeltaH === 0, `${sym} stagedDeltaH should be 0`);
    assert(el.thermodynamics.stagedDeltaG === 0, `${sym} stagedDeltaG should be 0`);
  }

  const invalidInputs = [
    { label: 'T=0', input: { elements: ['Fe'], T: 0 } },
    { label: 'T=-10', input: { elements: ['Fe'], T: -10 } },
    { label: 'T=NaN', input: { elements: ['Fe'], T: Number.NaN } },
    { label: 'P=0', input: { elements: ['Fe'], P: 0 } },
    { label: 'P=-1', input: { elements: ['Fe'], P: -1 } },
    { label: 'P=NaN', input: { elements: ['Fe'], P: Number.NaN } },
    { label: 'moles=0', input: { elements: [{ symbol: 'Fe', moles: 0 }] } },
    { label: 'moles=-2', input: { elements: [{ symbol: 'Fe', moles: -2 }] } },
    { label: 'moles=NaN', input: { elements: [{ symbol: 'Fe', moles: Number.NaN }] } },
  ];
  for (const { label, input } of invalidInputs) {
    let didThrow = false;
    try {
      react(input);
    } catch {
      didThrow = true;
    }
    assert(didThrow, `react(${label}) must throw explicitly`);
  }
});

check('phaseAt continuity & As sublimation, XeF2 Gibbs-Helmholtz slope, and previewCandidateGeometry((NH4)2SO4)', () => {
  const fe = TENSOR_BY_SYMBOL.Fe;
  assert(phaseAt(fe, fe.meltingPointK - 1) === 'solid', 'Fe below T_m should be solid');
  assert(phaseAt(fe, fe.meltingPointK) === 'liquid', 'Fe at T_m should be liquid');
  assert(phaseAt(fe, fe.boilingPointK - 1) === 'liquid', 'Fe below T_b should be liquid');
  assert(phaseAt(fe, fe.boilingPointK) === 'gas', 'Fe at T_b should be gas');

  const asT = TENSOR_BY_SYMBOL.As;
  assert(asT.meltingPointK > asT.boilingPointK, 'As expected to have mp > bp (sublimation at 1 bar)');
  assert(phaseAt(asT, asT.boilingPointK - 1) === 'solid', 'As below sublimation T_b should be solid');
  assert(phaseAt(asT, asT.boilingPointK) === 'gas', 'As at/above sublimation T_b should be gas');

  const xe700 = react({ elements: [{ symbol: 'Xe', moles: 1 }, { symbol: 'F', moles: 1 }], T: 700 });
  const xe750 = react({ elements: [{ symbol: 'Xe', moles: 1 }, { symbol: 'F', moles: 1 }], T: 750 });
  assert(xe700.primary?.formula === 'XeF2' && xe700.primary.metastable === true, 'XeF2 at 700 K should be metastable');
  assert(xe700.thermodynamics.deltaG > 0, `XeF2 at 700 K must retain true ΔG > 0, got ${xe700.thermodynamics.deltaG}`);
  const dGMeasured = xe750.thermodynamics.deltaG - xe700.thermodynamics.deltaG;
  const dGExpected = -xe700.thermodynamics.deltaS * (750 - 700) / 1000;
  close(dGMeasured, dGExpected, 1e-3, 'XeF2 Gibbs-Helmholtz slope 700->750 K');

  const nh4Res = react({
    elements: [
      { symbol: 'N', moles: 1 },
      { symbol: 'H', moles: 4 },
      { symbol: 'S', moles: 0.125 },
      { symbol: 'O', moles: 2 },
    ],
  });
  const amSulfCand = nh4Res.candidates.find(c => c.formula === '(NH4)2SO4');
  assert(amSulfCand, '(NH4)2SO4 candidate missing from N+H+S+O candidates');
  const prevGeom = previewCandidateGeometry(amSulfCand, 2);
  assert(prevGeom && prevGeom.mode === 'crystal', '(NH4)2SO4 preview should return crystal geometry');
  assertGeometryStoichAndSeparation(prevGeom, '(NH4)2SO4', 'previewCandidateGeometry((NH4)2SO4)', 0.5);
});

check('runVerification() schema, Tier 4 provenance categories, and npm run verify exit 0', () => {
  const report = runVerification();
  assert(report.schema === 'chemiverse.verify.v1', `unexpected schema ${report.schema}`);
  assert(report.summary.hardFail === 0, `expected hardFail === 0, got ${report.summary.hardFail}`);
  assert(report.categories['Reference Benchmarks']?.pass > 0, 'Reference Benchmarks category missing passes');
  assert(report.categories['Model Estimates']?.pass > 0, 'Model Estimates category missing passes');
  assert(report.summary.gap === 0, `expected all Tier 4 gaps closed (gap === 0), got ${report.summary.gap}`);

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const out = execFileSync('npm', ['run', 'verify', '--', '--no-write'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  assert(/GATE RESULT: PASS/.test(out), 'npm run verify did not report GATE RESULT: PASS');
});

check('HCP Ti and Ni3Ti geometry produce non-empty bonds (cutoff = 1.15 * a)', () => {
  for (const [label, els] of [
    ['Ti', ['Ti']],
    ['Ni3Ti', [{ symbol: 'Ni', moles: 3 }, { symbol: 'Ti', moles: 1 }]],
  ]) {
    const res = run(els);
    const geom = res.primary?.geometry;
    assert(geom && geom.lattice === 'HCP', `${label}: expected HCP lattice, got ${geom?.lattice}`);
    assert(Array.isArray(geom.bonds) && geom.bonds.length > 0, `${label}: expected bonds.length > 0, got ${geom.bonds?.length}`);
  }
});

check('trace mole ratios preserve atom conservation and never emit zero equation coefficients', () => {
  for (const [label, els] of [
    ['H:1e-6, O:1e3', [{ symbol: 'H', moles: 1e-6 }, { symbol: 'O', moles: 1e3 }]],
    ['H:1e-7, O:1e-7', [{ symbol: 'H', moles: 1e-7 }, { symbol: 'O', moles: 1e-7 }]],
  ]) {
    const res = react({ elements: els });
    assert(!res.inert, `${label} should react`);
    assertBalanced(res.equation, label);
    for (const part of res.equationParts) {
      assert(Number.isInteger(part.coeff) && part.coeff > 0,
        `${label}: invalid zero/non-positive coeff ${part.coeff} for ${part.formula}`);
    }
    const inAtoms = { 1: els[0].moles * 2, 8: els[1].moles * 2 };
    const outAtoms = {};
    for (const p of res.products) {
      const ac = parseFormula(p.formula).atomCounts;
      for (const [z, n] of Object.entries(ac)) {
        outAtoms[z] = (outAtoms[z] || 0) + n * p.moles;
      }
    }
    for (const z of ['1', '8']) {
      close(outAtoms[z] || 0, inAtoms[z], Math.max(1e-12, inAtoms[z] * 1e-6), `${label}: conserved Z=${z}`);
    }
  }
});

check('compound { formula } reactants conserve atoms and obey Second Law', () => {
  for (const formula of ['(NH4)2SO4', 'CuSO4·5H2O', 'Ca(OH)2']) {
    const res = react({ elements: [{ formula, moles: 1 }] });
    assert(res.thermodynamics.deltaG <= 1e-9, `${formula}: ΔG=${res.thermodynamics.deltaG} > 0`);
    if (!res.inert) assertBalanced(res.equation, formula);

    const expected = parseFormula(formula).atomCounts;
    const outAtoms = {};
    for (const p of res.products) {
      const ac = parseFormula(p.formula).atomCounts;
      for (const [z, n] of Object.entries(ac)) {
        outAtoms[z] = (outAtoms[z] || 0) + n * p.moles;
      }
    }
    for (const z of Object.keys(expected)) {
      close(outAtoms[z] || 0, expected[z], 1e-6, `${formula}: conserved Z=${z}`);
    }
  }
});

check('decimal stoichiometries (Fe1.5TiO3, Ca1.5TiO3) and chained adducts (CuSO4·5H2O·2NH3)', () => {
  const cases = [
    ['Fe1.5TiO3', { 26: 1.5, 22: 1, 8: 3 }, { Fe: 1.5, Ti: 1, O: 1.5 }],
    ['Ca1.5TiO3', { 20: 1.5, 22: 1, 8: 3 }, { Ca: 1.5, Ti: 1, O: 1.5 }],
    ['CuSO4·5H2O·2NH3', { 29: 1, 16: 1, 8: 9, 1: 16, 7: 2 }, { Cu: 1, S: 0.125, O: 4.5, H: 8, N: 1 }],
  ];
  for (const [raw, expZ, expMix] of cases) {
    const pf = parseFormula(raw);
    for (const [z, cnt] of Object.entries(expZ)) {
      close(pf.atomCounts[z] || 0, cnt, 1e-9, `parseFormula(${raw}) Z=${z}`);
    }
    const pm = parseMixInput(raw);
    assert(pm.ok, `parseMixInput(${raw}) failed: ${pm.error}`);
    const gotMix = Object.fromEntries(pm.entries.map(e => [e.symbol, e.moles]));
    for (const [sym, moles] of Object.entries(expMix)) {
      close(gotMix[sym] || 0, moles, 1e-9, `parseMixInput(${raw}) ${sym}`);
    }
  }
});

check('ultra-low pressure P = 1e-7 bar obeys exact RT·ln(P) without 1e-6 clamp', () => {
  const T = 298.15;
  const r1 = react({ elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }], T, P: 1 });
  const rLow = react({ elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }], T, P: 1e-7 });
  const rClamp = react({ elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }], T, P: 1e-6 });
  assert(!r1.inert && !rLow.inert, 'H2O should remain spontaneous at 298.15 K down to 1e-7 bar');
  const expectedShift = -3 * (R / 1000) * T * Math.log(1e-7);
  close(rLow.thermodynamics.deltaG - r1.thermodynamics.deltaG, expectedShift, 1e-4, 'H2O ΔG shift at 1e-7 bar');
  assert(Math.abs(rLow.thermodynamics.deltaG - rClamp.thermodynamics.deltaG) > 10,
    'P=1e-7 bar must not be clamped to 1e-6 bar');
});

check('encodeShareHash / decodeShareHash preserves tiny positive moles (1e-7)', () => {
  const hash = encodeShareHash({
    staged: [{ symbol: 'H', moles: 1e-7 }, { symbol: 'O', moles: 1 }],
    T: 298,
    logP: 0,
    supercell: 2,
  });
  const decoded = decodeShareHash(hash);
  assert(decoded && Array.isArray(decoded.staged) && decoded.staged.length === 2, 'decoded staged invalid');
  const hEntry = decoded.staged.find(([sym]) => sym === 'H');
  assert(hEntry && hEntry[1] > 0, `H moles lost or zeroed: ${JSON.stringify(hEntry)}`);
  close(hEntry[1], 1e-7, 1e-12, 'decoded H moles 1e-7');
});

check('un-tabulated polyatomic salts MgSO4 and NaMnO4 estimateSpeciesThermo use Z-keyed inferBonds cleanly', () => {
  for (const [label, syms, formula, expCentralZ] of [
    ['MgSO4', ['Mg', 'S', 'O'], 'MgSO4', 16],
    ['NaMnO4', ['Na', 'Mn', 'O'], 'NaMnO4', 25],
  ]) {
    const { candidates } = generateCandidates(syms.map(s => TENSOR_BY_SYMBOL[s]), { T: 298.15, P: 1 });
    const cand = candidates.find(c => c.formula === formula);
    assert(cand, `${label} candidate missing`);
    const th = estimateSpeciesThermo(cand, 298.15, 1);
    assert(Number.isFinite(th.deltaH) && th.deltaH < 0, `${label} deltaH invalid: ${th.deltaH}`);
    assert(Number.isFinite(th.bondEnergy) && th.bondEnergy > 0, `${label} bondEnergy invalid: ${th.bondEnergy}`);
    assert(cand.polyatomic && cand.polyatomic.atomCounts[expCentralZ] === 1,
      `${label} missing central atom Z=${expCentralZ}`);
  }
});

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
if (failures.length) {
  console.error(`\n${failures.length} test(s) failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} check(s) passed.`);
  process.exit(1);
}

console.log(`\n✓ ${passed} checks passed. All equations conserve atoms.`);
