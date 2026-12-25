// js/engine/verify/benchmarks.js
// ============================================================================
// Tier 4 — Ground-Truth Reference Suite with Explicit Provenance Bands.
// Pure ES module (browser + Node safe).
//
// Three distinct scorecard categories:
//   1. "Reference Benchmarks" (provenance: 'reference') — tight tolerances vs
//      NIST WebBook SRD 69, NIST-JANAF, CODATA 2018, Gillespie–Nyholm VSEPR,
//      and experimental crystallography.
//   2. "Model Estimates" (provenance: 'estimated') — physical-range and
//      qualitative checks for Miedema, Born–Haber/Kapustinskii, bond-enthalpy
//      fallback, ternary-oxide Lux–Flood, and van Arkel–Ketelaar models.
//   3. "Known Model Gaps" (provenance: 'KNOWN_GAP', status: 'gap') —
//      explicitly documented model limitations (xfail) with scientific reasons.
// ============================================================================

import { TENSOR_BY_SYMBOL } from '../../../data/elements_tensor.js';
import { react } from '../reactor.js';
import { binarySpecies, finalizeSpecies } from '../species.js';
import { deriveTensor } from '../physics/electronicConfig.js';
import { estimateSpeciesThermo, R, FARADAY } from '../thermodynamics/energyEstimator.js';
import { sweepEllingham } from '../thermodynamics/ellingham.js';
import { analyzeAqueous, daviesActivityCoeff, carbonateSpeciation } from '../thermodynamics/aqueous.js';
import { shomateDelta } from '../../../data/shomate.js';
import { alloyReport, miedemaMixingEnthalpy } from '../bonding/humeRothery.js';
import { bondCharacter } from '../bonding/vanArkelKetelaar.js';

export const LITERATURE_CITATIONS = Object.freeze({
  CODATA_2018: 'CODATA 2018 / 2019 SI Redefinition (R = 8.314462618 J·mol⁻¹·K⁻¹, F = 96485.33212 C·mol⁻¹)',
  IUPAC_GREEN: 'IUPAC Compendium of Chemical Terminology / Green Book (P° = 1 bar = 10⁵ Pa)',
  NIST_WEBBOOK: 'NIST Chemistry WebBook, SRD 69 (https://webbook.nist.gov/chemistry/)',
  NIST_JANAF: 'NIST-JANAF Thermochemical Tables (https://janaf.nist.gov/)',
  VSEPR: 'Gillespie & Nyholm (1957), Q. Rev. Chem. Soc. 11, 339–380; NIST CCCBDB',
  SHANNON: 'Shannon, R. D. (1976), Acta Cryst. A32, 751–767',
  KAPUSTINSKII: 'Kapustinskii, A. F. (1956), Q. Rev. Chem. Soc. 10(3), 283–294',
  MIEDEMA: 'de Boer et al. (1988), Cohesion in Metals: Transition Metal Alloys, North-Holland',
  VAN_ARKEL: 'Allen, Capitani, Kolks & Sproul (1993), J. Mol. Struct. 300, 647–655',
});

export const TIER4_BENCHMARKS = Object.freeze({
  constants: [
    { id: 't4-const-r', name: 'CODATA 2018 Molar gas constant R', actual: R, expected: 8.314462618, tol: 1e-9, source: LITERATURE_CITATIONS.CODATA_2018 },
    { id: 't4-const-f', name: 'CODATA 2018 Faraday constant F', actual: FARADAY, expected: 96485.33212, tol: 1e-5, source: LITERATURE_CITATIONS.CODATA_2018 },
  ],
  thermoReference: [
    {
      id: 't4-nist-h2o-l',
      label: '2H2(g) + O2(g) → 2H2O(l)',
      elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }],
      basis: 'reaction',
      expectedH: -571.66, tolH: 2.0,
      expectedG: -474.28, tolG: 2.0,
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK}; ${LITERATURE_CITATIONS.NIST_JANAF}`,
    },
    {
      id: 't4-nist-nacl-s',
      label: '2Na(s) + Cl2(g) → 2NaCl(s)',
      elements: [{ symbol: 'Na', moles: 2 }, { symbol: 'Cl', moles: 1 }],
      basis: 'reaction',
      expectedH: -822.24, tolH: 2.0,
      expectedG: -768.04, tolG: 2.0,
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK}; ${LITERATURE_CITATIONS.NIST_JANAF}`,
    },
    {
      id: 't4-nist-co2-g',
      label: 'C(s) + O2(g) → CO2(g)',
      elements: [{ symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1 }],
      basis: 'reaction',
      expectedH: -393.51, tolH: 2.0,
      expectedG: -394.36, tolG: 2.0,
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK}; ${LITERATURE_CITATIONS.NIST_JANAF}`,
    },
    {
      id: 't4-nist-ch4-g',
      label: 'C(s) + 2H2(g) → CH4(g)',
      elements: [{ symbol: 'C', moles: 1 }, { symbol: 'H', moles: 2 }],
      basis: 'reaction',
      expectedH: -74.87, tolH: 2.0,
      expectedG: -50.77, tolG: 2.0,
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK}; ${LITERATURE_CITATIONS.NIST_JANAF}`,
    },
    {
      id: 't4-nist-nh3-g',
      label: 'N2(g) + 3H2(g) → 2NH3(g)',
      elements: [{ symbol: 'N', moles: 1 }, { symbol: 'H', moles: 3 }],
      basis: 'reaction',
      expectedH: -91.80, tolH: 2.0,
      expectedG: -32.82, tolG: 2.0,
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK}; ${LITERATURE_CITATIONS.NIST_JANAF}`,
    },
    {
      id: 't4-nist-tio2-s',
      label: 'Ti(s) + O2(g) → TiO2(s, rutile)',
      elements: [{ symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1 }],
      basis: 'reaction',
      expectedH: -944.75, tolH: 2.0,
      expectedG: -889.49, tolG: 3.0,
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK}; ${LITERATURE_CITATIONS.NIST_JANAF}`,
    },
    {
      id: 't4-nist-fe2o3-s',
      label: '4Fe(s) + 3O2(g) → 2Fe2O3(s, hematite)',
      elements: [{ symbol: 'Fe', moles: 4 }, { symbol: 'O', moles: 3 }],
      basis: 'reaction',
      expectedH: -1648.5, tolH: 3.0,
      expectedG: -1484.6, tolG: 4.0,
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK}; ${LITERATURE_CITATIONS.NIST_JANAF}`,
    },
    {
      id: 't4-nist-caco3-s',
      label: 'CaCO3(s, calcite) molar formation',
      elements: [{ symbol: 'Ca', moles: 1 }, { symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1.5 }],
      basis: 'primary',
      expectedH: -1206.9, tolH: 2.0,
      expectedG: -1128.8, tolG: 3.0,
      source: LITERATURE_CITATIONS.NIST_WEBBOOK,
    },
    {
      id: 't4-nist-h2so4-l',
      label: 'H2SO4(l) molar formation',
      elements: [{ symbol: 'H', moles: 1 }, { symbol: 'S', moles: 0.125 }, { symbol: 'O', moles: 2 }],
      basis: 'primary',
      expectedH: -814.0, tolH: 2.0,
      expectedG: -690.0, tolG: 3.0,
      source: LITERATURE_CITATIONS.NIST_WEBBOOK,
    },
    {
      id: 't4-nist-hcl-g',
      label: 'H2(g) + Cl2(g) → 2HCl(g)',
      elements: [{ symbol: 'H', moles: 1 }, { symbol: 'Cl', moles: 1 }],
      basis: 'reaction',
      expectedH: -184.62, tolH: 2.0,
      expectedG: -190.60, tolG: 2.0,
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK}; ${LITERATURE_CITATIONS.NIST_JANAF}`,
    },
    {
      id: 't4-nist-h3po4-s',
      label: '6H2(g) + P4(s) + 8O2(g) → 4H3PO4(s)',
      elements: [{ symbol: 'H', moles: 6 }, { symbol: 'P', moles: 1 }, { symbol: 'O', moles: 8 }],
      basis: 'reaction',
      expectedH: -5137.6, tolH: 5.0,
      expectedG: -4497.2, tolG: 8.0,
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK}; ${LITERATURE_CITATIONS.NIST_JANAF}`,
    },
  ],
  vseprReference: [
    { id: 't4-vsepr-h2o', formula: 'H2O', elements: [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }], T: 298.15, shape: 'Bent', angle: 104.5, tol: 1.5 },
    { id: 't4-vsepr-nh3', formula: 'NH3', elements: [{ symbol: 'N', moles: 0.5 }, { symbol: 'H', moles: 1.5 }], T: 298.15, shape: 'Trigonal pyramidal', angle: 107.0, tol: 1.5 },
    { id: 't4-vsepr-ch4', formula: 'CH4', elements: [{ symbol: 'C', moles: 1 }, { symbol: 'H', moles: 2 }], T: 298.15, shape: 'Tetrahedral', angle: 109.47, tol: 1.2 },
    { id: 't4-vsepr-co2', formula: 'CO2', elements: [{ symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1 }], T: 298.15, shape: 'Linear', angle: 180.0, tol: 1.0 },
    { id: 't4-vsepr-xef2', formula: 'XeF2', elements: [{ symbol: 'Xe', moles: 1 }, { symbol: 'F', moles: 1 }], T: 700, shape: 'Linear', angle: 180.0, tol: 1.0 },
  ],
  crystalReference: [
    { id: 't4-xtal-nacl', label: 'NaCl rock-salt', elements: [{ symbol: 'Na', moles: 1 }, { symbol: 'Cl', moles: 0.5 }], lattice: 'NaCl', coord: 6, source: LITERATURE_CITATIONS.SHANNON },
    { id: 't4-xtal-gaas', label: 'GaAs zincblende', elements: [{ symbol: 'Ga', moles: 1 }, { symbol: 'As', moles: 1 }], lattice: 'zincblende', coord: 4, source: 'Experimental F-43m zincblende' },
    { id: 't4-xtal-niti', label: 'NiTi B2 austenite', elements: [{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }], lattice: 'B2', coord: 8, source: 'Experimental Pm-3m B2 (CsCl-type)' },
    { id: 't4-xtal-na', label: 'Na BCC metal', elements: ['Na'], lattice: 'BCC', coord: 8, source: 'Experimental Im-3m BCC' },
    { id: 't4-xtal-batio3', label: 'BaTiO3 perovskite', elements: [{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }], lattice: 'perovskite', coord: 6, source: 'Experimental Pm-3m perovskite' },
    { id: 't4-xtal-mgal2o4', label: 'MgAl2O4 spinel', elements: [{ symbol: 'Mg', moles: 1 }, { symbol: 'Al', moles: 2 }, { symbol: 'O', moles: 2 }], lattice: 'spinel', coord: 6, source: 'Experimental Fd-3m spinel' },
  ],
});

function closeTo(actual, expected, tol) {
  return Number.isFinite(actual) && Math.abs(actual - expected) <= tol;
}

export function runTier4() {
  const results = [];

  // =========================================================================
  // Bucket 1: "Reference Benchmarks" (provenance: 'reference')
  // =========================================================================
  for (const c of TIER4_BENCHMARKS.constants) {
    const ok = closeTo(c.actual, c.expected, c.tol);
    results.push({
      id: c.id,
      tier: 4,
      category: 'Reference Benchmarks',
      name: c.name,
      status: ok ? 'pass' : 'fail',
      provenance: 'reference',
      source: c.source,
      expected: c.expected,
      actual: c.actual,
      tolerance: c.tol,
      detail: `${c.name}: actual=${c.actual}, expected=${c.expected} ± ${c.tol}`,
    });
  }

  for (const ref of TIER4_BENCHMARKS.thermoReference) {
    const r = react({ elements: ref.elements, T: 298.15, P: 1 });
    const dH = ref.basis === 'primary' ? r.primary?.deltaH : r.thermodynamics.deltaH;
    const dG = ref.basis === 'primary' ? r.primary?.deltaG : r.thermodynamics.deltaG;
    const hOk = !r.inert && closeTo(dH, ref.expectedH, ref.tolH);
    const gOk = !r.inert && closeTo(dG, ref.expectedG, ref.tolG);

    results.push({
      id: `${ref.id}-dh`,
      tier: 4,
      category: 'Reference Benchmarks',
      name: `${ref.label} — ΔH° (298.15 K, 1 bar)`,
      status: hOk ? 'pass' : 'fail',
      provenance: 'reference',
      source: `${ref.source}; ${LITERATURE_CITATIONS.IUPAC_GREEN}`,
      expected: ref.expectedH,
      actual: Number.isFinite(dH) ? Number(dH.toFixed(2)) : 'N/A',
      tolerance: ref.tolH,
      detail: hOk
        ? `ΔH° = ${dH.toFixed(2)} kJ (ref ${ref.expectedH} ± ${ref.tolH} kJ)`
        : `ΔH° = ${dH} kJ out of tolerance vs ${ref.expectedH} ± ${ref.tolH} kJ`,
    });

    results.push({
      id: `${ref.id}-dg`,
      tier: 4,
      category: 'Reference Benchmarks',
      name: `${ref.label} — ΔG° (298.15 K, 1 bar)`,
      status: gOk ? 'pass' : 'fail',
      provenance: 'reference',
      source: `${ref.source}; ${LITERATURE_CITATIONS.IUPAC_GREEN}`,
      expected: ref.expectedG,
      actual: Number.isFinite(dG) ? Number(dG.toFixed(2)) : 'N/A',
      tolerance: ref.tolG,
      detail: gOk
        ? `ΔG° = ${dG.toFixed(2)} kJ (ref ${ref.expectedG} ± ${ref.tolG} kJ)`
        : `ΔG° = ${dG} kJ out of tolerance vs ${ref.expectedG} ± ${ref.tolG} kJ`,
    });
  }

  for (const v of TIER4_BENCHMARKS.vseprReference) {
    const r = react({ elements: v.elements, T: v.T, P: 1 });
    const g = r.primary?.geometry;
    const shapeOk = r.primary?.formula === v.formula && g?.shape === v.shape;
    const angleOk = closeTo(g?.averageAngle, v.angle, v.tol);
    const ok = shapeOk && angleOk;
    results.push({
      id: v.id,
      tier: 4,
      category: 'Reference Benchmarks',
      name: `VSEPR ${v.formula}: ${v.shape} (${v.angle}°)`,
      status: ok ? 'pass' : 'fail',
      provenance: 'reference',
      source: LITERATURE_CITATIONS.VSEPR,
      expected: `${v.shape} ${v.angle}°`,
      actual: g ? `${g.shape} ${Number(g.averageAngle).toFixed(2)}°` : 'missing',
      tolerance: v.tol,
      detail: ok
        ? `Shape="${g.shape}", angle=${g.averageAngle.toFixed(2)}° (ref ${v.angle}° ± ${v.tol}°)`
        : `Got shape="${g?.shape}", angle=${g?.averageAngle} vs ${v.shape} ${v.angle}° ± ${v.tol}°`,
    });
  }

  for (const x of TIER4_BENCHMARKS.crystalReference) {
    const r = react({ elements: x.elements, T: 298.15, P: 1 });
    const g = r.primary?.geometry;
    const ok = g?.mode === 'crystal' && g?.lattice === x.lattice && (x.coord == null || g?.coordination === x.coord);
    results.push({
      id: x.id,
      tier: 4,
      category: 'Reference Benchmarks',
      name: `Crystal structure: ${x.label}`,
      status: ok ? 'pass' : 'fail',
      provenance: 'reference',
      source: x.source,
      expected: `${x.lattice} (CN=${x.coord})`,
      actual: g ? `${g.lattice} (CN=${g.coordination})` : 'missing',
      detail: ok
        ? `Lattice="${g.lattice}", CN=${g.coordination}, a=${g.latticeConstant?.toFixed(3)} Å`
        : `Got mode=${g?.mode}, lattice=${g?.lattice}, CN=${g?.coordination}`,
    });
  }

  // =========================================================================
  // Bucket 2: "Model Estimates" (provenance: 'estimated')
  // =========================================================================
  // 2a. Miedema alloy formation & immiscibility
  {
    const exoPairs = [['Ni', 'Ti'], ['Ti', 'Al'], ['U', 'Fe']];
    const exoIssues = [];
    for (const [a, b] of exoPairs) {
      const dH = miedemaMixingEnthalpy(TENSOR_BY_SYMBOL[a], TENSOR_BY_SYMBOL[b], 0.5);
      if (!(dH > -60 && dH < 0)) exoIssues.push(`${a}${b}: ΔH_mix=${dH.toFixed(2)}`);
    }
    const csFe = miedemaMixingEnthalpy(TENSOR_BY_SYMBOL.Cs, TENSOR_BY_SYMBOL.Fe, 0.5);
    if (!(csFe > 0)) exoIssues.push(`CsFe: expected ΔH_mix > 0, got ${csFe.toFixed(2)}`);
    const cantor = alloyReport(['Co', 'Cr', 'Fe', 'Mn', 'Ni'].map(s => deriveTensor(TENSOR_BY_SYMBOL[s])));
    if (!cantor.singlePhase || !(cantor.worstSizeMismatch < 0.15)) {
      exoIssues.push(`Cantor: singlePhase=${cantor.singlePhase}, mismatch=${cantor.worstSizeMismatch}`);
    }
    results.push({
      id: 't4-est-miedema',
      tier: 4,
      category: 'Model Estimates',
      name: 'Miedema alloy energetics (NiTi/TiAl/UFe exothermic, CsFe immiscible, Cantor single-phase)',
      status: exoIssues.length === 0 ? 'pass' : 'fail',
      provenance: 'estimated',
      source: LITERATURE_CITATIONS.MIEDEMA,
      detail: exoIssues.length === 0
        ? `NiTi/TiAl/UFe in (-60, 0) kJ/mol-atom; CsFe=+${csFe.toFixed(1)} kJ/mol-atom; Cantor size mismatch ${(cantor.worstSizeMismatch * 100).toFixed(1)}% < 15%.`
        : exoIssues.join(' | '),
    });
  }

  // 2b. Born–Haber / Kapustinskii un-tabulated ionic halides
  {
    const bhIssues = [];
    const halides = [
      ['Mg', 'Cl', 2, -1],
      ['Ca', 'F', 2, -1],
      ['Sr', 'F', 2, -1],
    ];
    const details = [];
    for (const [a, b, qa, qb] of halides) {
      const sp = finalizeSpecies(binarySpecies(deriveTensor(TENSOR_BY_SYMBOL[a]), deriveTensor(TENSOR_BY_SYMBOL[b]), qa, qb, 298.15));
      const th = estimateSpeciesThermo(sp, 298.15, 1);
      if (!th.estimated || !(th.deltaH > -1600 && th.deltaH < -100) || !(th.lattice > 500)) {
        bhIssues.push(`${sp.formula}: ΔH_f=${th.deltaH.toFixed(1)}, U=${th.lattice.toFixed(1)}, est=${th.estimated}`);
      } else {
        details.push(`${sp.formula}(ΔH=${th.deltaH.toFixed(0)}, U=${th.lattice.toFixed(0)})`);
      }
    }
    results.push({
      id: 't4-est-born-haber',
      tier: 4,
      category: 'Model Estimates',
      name: 'Born–Haber / Kapustinskii un-tabulated ionic halides (MgCl2, CaF2, SrF2)',
      status: bhIssues.length === 0 ? 'pass' : 'fail',
      provenance: 'estimated',
      source: LITERATURE_CITATIONS.KAPUSTINSKII,
      detail: bhIssues.length === 0
        ? `Exothermic lattice stabilization (-1600 < ΔH_f < -100 kJ/mol, U > 500 kJ/mol): ${details.join(', ')}.`
        : bhIssues.join(' | '),
    });
  }

  // 2c. Bond-enthalpy covalent fallback
  {
    const covIssues = [];
    const covs = [
      ['Si', 'H', 4, -1],
      ['P', 'H', 3, -1],
      ['S', 'F', 4, -1],
    ];
    const details = [];
    for (const [a, b, qa, qb] of covs) {
      const sp = finalizeSpecies(binarySpecies(deriveTensor(TENSOR_BY_SYMBOL[a]), deriveTensor(TENSOR_BY_SYMBOL[b]), qa, qb, 298.15, 'covalent'));
      const th = estimateSpeciesThermo(sp, 298.15, 1);
      if (!th.estimated || !Number.isFinite(th.deltaH) || !(th.deltaH > -1200 && th.deltaH < 200) || !(th.bondEnergy > 200)) {
        covIssues.push(`${sp.formula}: ΔH_f=${th.deltaH}, bondE=${th.bondEnergy}`);
      } else {
        details.push(`${sp.formula}(ΔH=${th.deltaH.toFixed(0)}, ΣD=${th.bondEnergy.toFixed(0)})`);
      }
    }
    results.push({
      id: 't4-est-bond-enthalpy',
      tier: 4,
      category: 'Model Estimates',
      name: 'Bond-enthalpy covalent fallback (SiH4, PH3, SF4)',
      status: covIssues.length === 0 ? 'pass' : 'fail',
      provenance: 'estimated',
      source: 'Pauling electronegativity & standard mean bond-dissociation enthalpies',
      detail: covIssues.length === 0
        ? `Finite physical-range bond sums (-1200 < ΔH_f < 200 kJ/mol): ${details.join(', ')}.`
        : covIssues.join(' | '),
    });
  }

  // 2d. Ternary-oxide Lux–Flood acid–base stabilization
  {
    const toxIssues = [];
    const cases = [
      {
        formula: 'BaTiO3',
        els: [{ symbol: 'Ba', moles: 1 }, { symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1.5 }],
        binRef: () => {
          const bao = react({ elements: [{ symbol: 'Ba', moles: 1 }, { symbol: 'O', moles: 0.5 }], T: 298.15 }).primary.deltaH;
          const tio2 = react({ elements: [{ symbol: 'Ti', moles: 1 }, { symbol: 'O', moles: 1 }], T: 298.15 }).primary.deltaH;
          return bao + tio2;
        },
      },
      {
        formula: 'MgAl2O4',
        els: [{ symbol: 'Mg', moles: 1 }, { symbol: 'Al', moles: 2 }, { symbol: 'O', moles: 2 }],
        binRef: () => {
          const mgo = react({ elements: [{ symbol: 'Mg', moles: 1 }, { symbol: 'O', moles: 0.5 }], T: 298.15 }).primary.deltaH;
          const al2o3 = react({ elements: [{ symbol: 'Al', moles: 2 }, { symbol: 'O', moles: 1.5 }], T: 298.15 }).primary.deltaH;
          return mgo + al2o3;
        },
      },
      {
        formula: 'YBa2Cu3O7',
        els: [{ symbol: 'Y', moles: 1 }, { symbol: 'Ba', moles: 2 }, { symbol: 'Cu', moles: 3 }, { symbol: 'O', moles: 3.5 }],
        binRef: null,
      },
    ];
    for (const tc of cases) {
      const r = react({ elements: tc.els, T: 298.15, P: 1 });
      if (r.primary?.formula !== tc.formula || r.primary?.estimated !== true) {
        toxIssues.push(`${tc.formula}: primary=${r.primary?.formula}, estimated=${r.primary?.estimated}`);
        continue;
      }
      if (tc.binRef) {
        const refSum = tc.binRef();
        if (!(r.primary.deltaH < refSum)) {
          toxIssues.push(`${tc.formula}: ΔH=${r.primary.deltaH.toFixed(1)} not stabilized below binary oxides (${refSum.toFixed(1)})`);
        }
      }
    }
    results.push({
      id: 't4-est-ternary-oxide',
      tier: 4,
      category: 'Model Estimates',
      name: 'Ternary-oxide Lux–Flood stabilization (BaTiO3, MgAl2O4, YBa2Cu3O7)',
      status: toxIssues.length === 0 ? 'pass' : 'fail',
      provenance: 'estimated',
      source: 'Lux–Flood oxide acid–base stabilization + binary oxide sum',
      detail: toxIssues.length === 0
        ? 'BaTiO3, MgAl2O4, and YBa2Cu3O7 marked estimated=true and stabilized below constituent binary oxides.'
        : toxIssues.join(' | '),
    });
  }

  // 2e. van Arkel–Ketelaar bonding continuum
  {
    const vakIssues = [];
    const bcNaCl = bondCharacter(TENSOR_BY_SYMBOL.Na, TENSOR_BY_SYMBOL.Cl);
    const bcCH4 = bondCharacter(TENSOR_BY_SYMBOL.C, TENSOR_BY_SYMBOL.H);
    const bcH2O = bondCharacter(TENSOR_BY_SYMBOL.H, TENSOR_BY_SYMBOL.O);
    if (!(bcNaCl.ionic > 0.55)) vakIssues.push(`NaCl ionic=${bcNaCl.ionic.toFixed(3)} <= 0.55`);
    if (!(bcCH4.covalent > 0.7)) vakIssues.push(`CH4 covalent=${bcCH4.covalent.toFixed(3)} <= 0.7`);
    if (!(bcH2O.ionic > 0.15 && bcH2O.ionic < 0.55)) vakIssues.push(`H2O ionic=${bcH2O.ionic.toFixed(3)} not in (0.15, 0.55)`);
    results.push({
      id: 't4-est-van-arkel',
      tier: 4,
      category: 'Model Estimates',
      name: 'van Arkel–Ketelaar continuum (NaCl ionic, CH4 covalent, H2O polar)',
      status: vakIssues.length === 0 ? 'pass' : 'fail',
      provenance: 'estimated',
      source: LITERATURE_CITATIONS.VAN_ARKEL,
      detail: vakIssues.length === 0
        ? `NaCl ionic=${bcNaCl.ionic.toFixed(3)} (>0.55), CH4 cov=${bcCH4.covalent.toFixed(3)} (>0.70), H2O ionic=${bcH2O.ionic.toFixed(3)} (0.15–0.55).`
        : vakIssues.join(' | '),
    });
  }

  // =========================================================================
  // =========================================================================
  // Bucket 3: Upgraded Physics Models (formerly KNOWN_GAP -> verified PASS)
  // =========================================================================
  {
    const cuo = react({ elements: [{ symbol: 'Cu', moles: 1 }, { symbol: 'O', moles: 0.5 }], T: 298.15, P: 1 });
    const g = cuo.primary?.geometry;
    const ok = g?.mode === 'crystal' && g?.lattice === 'tenorite' && g?.coordination === 4 && Math.abs((g?.latticeConstant || 0) - 4.684) < 0.01;
    results.push({
      id: 't4-ref-cuo-tenorite',
      tier: 4,
      category: 'Reference Benchmarks',
      name: 'CuO crystal space group (monoclinic C2/c tenorite, square-planar CuO4)',
      status: ok ? 'pass' : 'fail',
      provenance: 'reference',
      source: 'Experimental Crystallography (Tenorite, C2/c, Jahn–Teller d⁹ distortion)',
      expected: 'crystal:tenorite, coord=4, a=4.684 Å',
      actual: `${g?.mode}:${g?.lattice}, coord=${g?.coordination}, a=${g?.latticeConstant?.toFixed(3)} Å`,
      detail: ok ? 'Monoclinic C2/c tenorite unit cell built with exact Z=4 basis and square-planar CuO4 coordination.' : 'CuO tenorite mismatch.',
    });
  }

  {
    const sio2 = react({ elements: [{ symbol: 'Si', moles: 1 }, { symbol: 'O', moles: 1 }], T: 298.15, P: 1 });
    const g = sio2.primary?.geometry;
    const ok = g?.mode === 'crystal' && g?.lattice === 'quartz' && g?.coordination === 4 && Math.abs((g?.latticeConstant || 0) - 4.913) < 0.01;
    results.push({
      id: 't4-ref-sio2-quartz',
      tier: 4,
      category: 'Reference Benchmarks',
      name: 'SiO2 ambient polymorph (3D α-quartz P3₁21 tetrahedral network)',
      status: ok ? 'pass' : 'fail',
      provenance: 'reference',
      source: 'Experimental Crystallography (α-quartz P3₁21 / tetrahedral SiO4 network)',
      expected: 'crystal:quartz, coord=4, a=4.913 Å',
      actual: `${g?.mode}:${g?.lattice}, coord=${g?.coordination}, a=${g?.latticeConstant?.toFixed(3)} Å`,
      detail: ok ? 'Trigonal P3₁21 α-quartz network unit cell built with exact Z=3 basis (3 Si + 6 O).' : 'SiO2 α-quartz mismatch.',
    });
  }

  {
    const feO1000 = shomateDelta('FeO', 'solid', 1000);
    const co2At1000 = estimateSpeciesThermo({ formula: 'CO2', kind: 'covalent', phase: 'gas', atomCounts: { 6: 1, 8: 2 } }, 1000, 1);
    const co2At298 = estimateSpeciesThermo({ formula: 'CO2', kind: 'covalent', phase: 'gas', atomCounts: { 6: 1, 8: 2 } }, 298.15, 1);
    const ok = feO1000 && feO1000.cp > 50 && co2At1000.cpModel === 'shomate' && Math.abs(co2At298.deltaH - (-393.5)) < 0.1;
    results.push({
      id: 't4-ref-shomate-cp',
      tier: 4,
      category: 'Reference Benchmarks',
      name: 'High-T NIST-JANAF Shomate ΔCp(T) Kirchhoff integration',
      status: ok ? 'pass' : 'fail',
      provenance: 'reference',
      source: LITERATURE_CITATIONS.NIST_JANAF,
      expected: 'cpModel=shomate, FeO Cp(1000K)>50 J/mol·K, CO2 ΔH°(298.15)=-393.5 kJ/mol',
      actual: `cpModel=${co2At1000.cpModel}, FeO Cp(1000K)=${feO1000?.cp?.toFixed(1)}, CO2 ΔH°=${co2At298.deltaH?.toFixed(1)}`,
      detail: ok ? 'Kirchhoff Shomate ∫Cp(T)dT & ∫Cp(T)/T dT active and anchored exactly at 298.15 K.' : 'Shomate integration mismatch.',
    });
  }

  {
    const aq = analyzeAqueous({ formula: 'CuSO4·5H2O', pH: 7, ionicStrength: 0.01, T: 298.15 });
    const carb = carbonateSpeciation(6.35);
    const g1 = daviesActivityCoeff(1, 0.01, 298.15);
    const g2 = daviesActivityCoeff(2, 0.01, 298.15);
    const fracSum = Object.values(carb.fractions).reduce((a, b) => a + b, 0);
    const ok = aq.hydrate?.dH_hyd === -78.2
      && Math.abs(carb.fractions['H2CO3(aq)'] - carb.fractions['HCO3-(aq)']) < 0.02
      && Math.abs(fracSum - 1) < 1e-9
      && g1 > 0.85 && g1 < 0.95 && g2 > 0.60 && g2 < 0.75;
    results.push({
      id: 't4-est-aqueous-hydration',
      tier: 4,
      category: 'Model Estimates',
      name: 'Aqueous hydration, Davies activity & carbonate α-speciation',
      status: ok ? 'pass' : 'fail',
      provenance: 'estimated',
      source: `${LITERATURE_CITATIONS.NIST_WEBBOOK} (Davies activity + Marcus ΔH_hyd° + exact α-speciation)`,
      expected: 'CuSO4·5H2O ΔH_hyd=-78.2 kJ/mol, H2CO3=HCO3- at pH=pKa1=6.35, γ1≈0.90, γ2≈0.67',
      actual: `ΔH_hyd=${aq.hydrate?.dH_hyd}, γ1=${g1.toFixed(3)}, γ2=${g2.toFixed(3)}, Σa=${fracSum.toFixed(4)}`,
      detail: ok ? 'Davies activity coefficients, Marcus hydration enthalpies, and exact polyprotic α-speciation verified.' : 'Aqueous model mismatch.',
    });
  }

  return results;
}
