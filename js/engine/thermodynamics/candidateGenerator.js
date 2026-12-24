// engine/thermodynamics/candidateGenerator.js
// ============================================================================
// Enumerates chemically plausible product species from the staged elements.
// Candidates come from oxidation-state combinatorics, polyatomic-ion charge
// balancing and metallic solid-solution rules — never from a reaction lookup
// table.
// ============================================================================

import { ELEMENTS_TENSOR } from '../../../data/elements_tensor.js';
import { isMetal, isNobleGas } from '../physics/electronicConfig.js';
import {
  elementSpecies, binarySpecies, polyatomicSpecies, finalizeSpecies,
  POLYATOMIC_ANIONS, POLYATOMIC_CATIONS,
} from '../species.js';
import { estimateSpeciesThermo } from './energyEstimator.js';
import { nobleGasBarrier } from '../bonding/nobleGasBarrier.js';

function positiveStates(t) {
  const s = (t.allowedOxStates || []).filter(q => q > 0);
  if (s.length) return [...new Set(s)].sort((a, b) => a - b);
  if (isMetal(t)) return [Math.min(4, Math.max(1, t.group || 2))];
  return [];
}

function negativeStates(t) {
  return [...new Set((t.allowedOxStates || []).filter(q => q < 0))].sort((a, b) => b - a);
}

function enOf(t) {
  return t.chiAllen > 0.05 ? t.chiAllen : (t.chiPauling ?? 0);
}

/**
 * A cation must not be substantially more electronegative than its anion.
 * This blocks combinatorial nonsense such as H₃Cl (Cl(+3) with H(−1)) while
 * preserving real species like HCl, NaH, NH₃ and CH₄.
 */
function cationFits(cation, anion) {
  return enOf(cation) <= enOf(anion) + 0.25;
}

function addCandidate(map, sp, T, P, context) {
  if (map.has(sp.id)) return;
  if (!sp.atomCounts || !Object.keys(sp.atomCounts).length) return;
  // Noble-gas compounds face a kinetic barrier.
  if (context.noble && context.partner) {
    const barrier = nobleGasBarrier(context.noble, context.partner, T);
    if (!barrier.accessible) {
      sp.kineticBarrier = barrier;
      sp.excluded = true;
      map.set(sp.id, sp);
      return;
    }
    sp.kineticBarrier = barrier;
  }
  const thermo = estimateSpeciesThermo(sp, T, P);
  sp.thermo = thermo;
  if (sp.kind !== 'element') sp.estimated = thermo.estimated;
  // Kinetically accessible noble-gas compounds are metastable: they can be
  // trapped even when ΔG_f > 0. Preserve true physical thermo.deltaG and give
  // the LP a separate selection bias (lpDeltaG) so thermodynamics stays honest.
  if (sp.kineticBarrier?.accessible && thermo.deltaG > 0) {
    sp.metastable = true;
    sp.lpDeltaG = -5;
  }
  map.set(sp.id, sp);
}

/**
 * @param {object[]} tensors staged element tensors
 * @param {{T:number,P:number}} conditions
 */
export function generateCandidates(tensors, { T = 298.15, P = 1 } = {}) {
  const map = new Map();
  const unique = [];
  const seenZ = new Set();
  for (const t of tensors) if (!seenZ.has(t.Z)) { seenZ.add(t.Z); unique.push(t); }
  unique.sort((a, b) => a.Z - b.Z);

  // 1. Elemental standard states (leftover / unreacted channel).
  for (const t of unique) addCandidate(map, finalizeSpecies(elementSpecies(t, T)), T, P, {});

  // 2. Binary compounds from charge combinatorics.
  for (let i = 0; i < unique.length; i++) {
    for (let j = i + 1; j < unique.length; j++) {
      const A = unique[i], B = unique[j];
      const posA = positiveStates(A), negA = negativeStates(A);
      const posB = positiveStates(B), negB = negativeStates(B);
      const metalCount = unique.filter(isMetal).length;
      const metalCarbide = (A.Z === 6 && isMetal(B)) || (B.Z === 6 && isMetal(A));
      if (metalCount >= 3 && metalCarbide) continue;

      for (const qA of posA) {
        for (const qB of negB) {
          if (Math.abs(qA) > 4 || Math.abs(qB) > 4) continue;
          if (!cationFits(A, B)) continue;
          const noble = isNobleGas(A) ? A : isNobleGas(B) ? B : null;
          const partner = noble === A ? B : noble === B ? A : null;
          addCandidate(map, finalizeSpecies(binarySpecies(A, B, qA, qB, T)),
            T, P, { noble, partner });
        }
      }
      for (const qB of posB) {
        for (const qA of negA) {
          if (Math.abs(qB) > 4 || Math.abs(qA) > 4) continue;
          if (!cationFits(B, A)) continue;
          const noble = isNobleGas(A) ? A : isNobleGas(B) ? B : null;
          const partner = noble === A ? B : noble === B ? A : null;
          addCandidate(map, finalizeSpecies(binarySpecies(B, A, qB, qA, T)),
            T, P, { noble, partner });
        }
      }

      // 3. Metallic solid solutions / intermetallics. With three or more
      // metals we keep only the single-phase multi-component solution; binary
      // intermetallics would otherwise fragment the alloy.
      if (isMetal(A) && isMetal(B) && unique.filter(isMetal).length < 3) {
        const [M1, M2] = A.symbol.localeCompare(B.symbol) <= 0 ? [A, B] : [B, A];
        for (const [x1, x2] of [[1, 1], [1, 3], [3, 1], [1, 2], [2, 1]]) {
          addCandidate(map, finalizeSpecies({
            id: `alloy:${M1.symbol}${x1}${M2.symbol}${x2}`,
            formula: `${M1.symbol}${x1 === 1 ? '' : x1}${M2.symbol}${x2 === 1 ? '' : x2}`,
            name: `${M1.name}–${M2.name} alloy`,
            atomCounts: { [M1.Z]: x1, [M2.Z]: x2 },
            charge: 0,
            kind: 'alloy',
            phase: 'solid',
            lattice: 'FCC',
            tensors: [M1, M2],
            atoms: [...Array(x1).fill(M1.Z), ...Array(x2).fill(M2.Z)],
            bonds: [],
            color: M1.color,
          }), T, P, {});
        }
      }
    }
  }

  // 4. Polyatomic ionic compounds (acids, hydroxides, carbonates, nitrates…).
  const present = new Set(unique.map(t => t.Z));
  for (const anion of POLYATOMIC_ANIONS) {
    const anionZ = Object.keys(anion.atomCounts).map(Number);
    if (!anionZ.every(z => present.has(z))) continue;
    for (const cation of unique) {
      if (isNobleGas(cation)) continue;
      for (const q of positiveStates(cation)) {
        if (q > 4) continue;
        addCandidate(map, finalizeSpecies(polyatomicSpecies(cation, q, anion, T)), T, P, {});
      }
    }
    // Ammonium salts.
    if (present.has(1) && present.has(7)) {
      for (const cat of POLYATOMIC_CATIONS) {
        const catZ = Object.keys(cat.atomCounts).map(Number);
        if (!catZ.every(z => present.has(z))) continue;
        const g = gcd(Math.abs(cat.charge), Math.abs(anion.charge));
        const nCat = Math.abs(anion.charge) / g;
        const nAn = Math.abs(cat.charge) / g;
        const counts = {};
        for (const [z, n] of Object.entries(cat.atomCounts)) {
          counts[z] = (counts[z] || 0) + n * nCat;
        }
        for (const [z, n] of Object.entries(anion.atomCounts)) {
          counts[z] = (counts[z] || 0) + n * nAn;
        }
        const catPart = nCat === 1 ? cat.formula : `(${cat.formula})${nCat}`;
        const anPart = nAn === 1 ? anion.formula : `(${anion.formula})${nAn}`;
        const formula = `${catPart}${anPart}`;
        const sp = finalizeSpecies({
          id: `${cat.formula}${nCat}${anion.formula}${nAn}`,
          formula,
          name: `Ammonium ${anion.name}`,
          atomCounts: counts,
          charge: 0,
          kind: 'ionic-polyatomic',
          phase: 'solid',
          lattice: 'ionic',
          ions: [
            { Z: 7, q: cat.charge, n: nCat, poly: cat.formula, atomCounts: { ...cat.atomCounts } },
            { poly: anion.formula, q: anion.charge, n: nAn, atomCounts: { ...anion.atomCounts } },
          ],
          tensors: [ELEMENTS_TENSOR[6], ELEMENTS_TENSOR[0]],
          atoms: [],
          bonds: [],
          polyatomic: anion,
          polyatomicCation: cat,
          chargePair: [cat.charge, anion.charge],
          color: ELEMENTS_TENSOR[6].color,
        });
        addCandidate(map, sp, T, P, {});
      }
    }
  }

  // 5. Multi-metal solid solution (e.g. stainless steel, Cantor alloy).
  const metals = unique.filter(isMetal).sort((a, b) => a.symbol.localeCompare(b.symbol));
  if (metals.length >= 3) {
    const atomCounts = {};
    for (const m of metals) atomCounts[m.Z] = 1;
    addCandidate(map, finalizeSpecies({
      id: `alloy:${metals.map(m => m.symbol).join('')}`,
      formula: metals.map(m => m.symbol).join(''),
      name: `${metals.map(m => m.name).join('–')} solid solution`,
      atomCounts,
      charge: 0,
      kind: 'alloy',
      phase: 'solid',
      lattice: 'FCC',
      tensors: metals,
      atoms: metals.map(m => m.Z),
      bonds: [],
      color: metals[0].color,
    }), T, P, {});
  }

  // 6. Charge-balanced ternary oxides (perovskites ABO3, spinels AB2O4,
  // orthosilicates/titanates A2BO4) and YBa2Cu3O7 when O is present.
  if (present.has(8)) {
    const oxideCations = unique.filter(t => t.Z !== 8 && t.Z !== 1 && !isNobleGas(t)
      && (isMetal(t) || t.category === 'metalloid' || t.Z === 14));
    // Exclude C, N, S, halogens from ternary-oxide B-sites so polyatomic salts win there.
    const skipB = new Set([6, 7, 9, 16, 17, 35, 53]);
    const validCations = oxideCations.filter(t => !skipB.has(t.Z));

    for (let i = 0; i < validCations.length; i++) {
      for (let j = i + 1; j < validCations.length; j++) {
        const t1 = validCations[i], t2 = validCations[j];
        const pos1 = positiveStates(t1), pos2 = positiveStates(t2);
        const en1 = enOf(t1), en2 = enOf(t2);
        const pairs = [
          [t1, pos1, t2, pos2],
          [t2, pos2, t1, pos1],
        ];
        for (const [A, pA, B, pB] of pairs) {
          for (const qA of pA) {
            for (const qB of pB) {
              // Perovskite / metasilicate / titanate ABO3: qA + qB = 6
              if (qA + qB === 6 && qA <= qB && (qA !== qB || enOf(A) <= enOf(B))) {
                const formula = `${A.symbol}${B.symbol}O3`;
                addCandidate(map, finalizeSpecies({
                  id: `oxide:${formula}`,
                  formula,
                  name: `${A.name} ${B.name} trioxide`,
                  atomCounts: { [A.Z]: 1, [B.Z]: 1, 8: 3 },
                  charge: 0,
                  kind: 'ternary-oxide',
                  phase: 'solid',
                  lattice: 'perovskite',
                  oxideSites: [{ Z: A.Z, q: qA, n: 1 }, { Z: B.Z, q: qB, n: 1 }],
                  ions: [{ Z: A.Z, q: qA, n: 1 }, { Z: B.Z, q: qB, n: 1 }, { Z: 8, q: -2, n: 3 }],
                  tensors: [A, B, ELEMENTS_TENSOR[7]],
                  atoms: [A.Z, B.Z, 8, 8, 8],
                  bonds: [],
                  color: A.color,
                }), T, P, {});
              }
              // Spinel AB2O4: qA + 2*qB = 8 (classic +2 / +3)
              if (qA === 2 && qB === 3) {
                const formula = `${A.symbol}${B.symbol}2O4`;
                addCandidate(map, finalizeSpecies({
                  id: `oxide:${formula}`,
                  formula,
                  name: `${A.name} ${B.name} spinel`,
                  atomCounts: { [A.Z]: 1, [B.Z]: 2, 8: 4 },
                  charge: 0,
                  kind: 'ternary-oxide',
                  phase: 'solid',
                  lattice: 'spinel',
                  oxideSites: [{ Z: A.Z, q: 2, n: 1 }, { Z: B.Z, q: 3, n: 2 }],
                  ions: [{ Z: A.Z, q: 2, n: 1 }, { Z: B.Z, q: 3, n: 2 }, { Z: 8, q: -2, n: 4 }],
                  tensors: [A, B, ELEMENTS_TENSOR[7]],
                  atoms: [A.Z, B.Z, B.Z, 8, 8, 8, 8],
                  bonds: [],
                  color: B.color,
                }), T, P, {});
              }
              // Orthosilicate / orthotitanate A2BO4: 2*qA + qB = 8 (classic +2 / +4)
              if (qA === 2 && qB === 4 && enOf(A) <= enOf(B) + 0.1) {
                const formula = `${A.symbol}2${B.symbol}O4`;
                addCandidate(map, finalizeSpecies({
                  id: `oxide:${formula}`,
                  formula,
                  name: `${A.name} ${B.name} orthoxide`,
                  atomCounts: { [A.Z]: 2, [B.Z]: 1, 8: 4 },
                  charge: 0,
                  kind: 'ternary-oxide',
                  phase: 'solid',
                  lattice: 'olivine',
                  oxideSites: [{ Z: A.Z, q: 2, n: 2 }, { Z: B.Z, q: 4, n: 1 }],
                  ions: [{ Z: A.Z, q: 2, n: 2 }, { Z: B.Z, q: 4, n: 1 }, { Z: 8, q: -2, n: 4 }],
                  tensors: [A, B, ELEMENTS_TENSOR[7]],
                  atoms: [A.Z, A.Z, B.Z, 8, 8, 8, 8],
                  bonds: [],
                  color: A.color,
                }), T, P, {});
              }
            }
          }
        }
        void en1; void en2;
      }
    }

    // High-Tc cuprate superconductor YBa2Cu3O7 when Y + Ba + Cu + O are present.
    if (present.has(39) && present.has(56) && present.has(29)) {
      addCandidate(map, finalizeSpecies({
        id: 'oxide:YBa2Cu3O7',
        formula: 'YBa2Cu3O7',
        name: 'yttrium barium copper oxide (YBCO)',
        atomCounts: { 39: 1, 56: 2, 29: 3, 8: 7 },
        charge: 0,
        kind: 'ternary-oxide',
        phase: 'solid',
        lattice: 'perovskite',
        oxideSites: [
          { Z: 39, q: 3, n: 1 },
          { Z: 56, q: 2, n: 2 },
          { Z: 29, q: 2, n: 2 },
          { Z: 29, q: 3, n: 1 },
        ],
        ions: [
          { Z: 39, q: 3, n: 1 },
          { Z: 56, q: 2, n: 2 },
          { Z: 29, q: 2, n: 2 },
          { Z: 29, q: 3, n: 1 },
          { Z: 8, q: -2, n: 7 },
        ],
        tensors: [ELEMENTS_TENSOR[38], ELEMENTS_TENSOR[55], ELEMENTS_TENSOR[28], ELEMENTS_TENSOR[7]],
        atoms: [39, 56, 56, 29, 29, 29, 8, 8, 8, 8, 8, 8, 8],
        bonds: [],
        color: '#22c55e',
      }), T, P, {});
    }
  }

  const candidates = [...map.values()].filter(sp => !sp.excluded);
  const excluded = [...map.values()].filter(sp => sp.excluded);
  return { candidates, excluded, T, P };
}

function gcd(a, b) { while (b) { [a, b] = [b, a % b]; } return a || 1; }
