// js/engine/verify/fuzzSweep.js
// ============================================================================
// Tier 5 — Exhaustive 118-Element Sweep & Deterministic Seeded Mixture Fuzzing.
// Pure ES module (browser + Node safe).
//
//   • Exhaustive 118-element sweep across 3 (T, P) regimes (354 runs),
//     checking Tier 1 (auditReactionResult) & Tier 2 (phaseAt, k=2 scaling).
//   • Deterministic seeded sweep (FUZZ_SEED = 0x5EED2026) of 300 binary,
//     100 ternary, and 80 quaternary mixtures across 3 (T, P) regimes (480
//     mixtures), checking Tiers 1–3 on every single swept mixture.
// ============================================================================

import { ELEMENTS_TENSOR, TENSOR_BY_SYMBOL } from '../../../data/elements_tensor.js';
import { react } from '../reactor.js';
import { parseFormula } from '../formula.js';
import { phaseAt } from '../physics/quantumNuance.js';
import { sweepEllingham } from '../thermodynamics/ellingham.js';
import { alloyReport } from '../bonding/humeRothery.js';
import { auditReactionResult } from './invariants.js';

export const FUZZ_SEED = 0x5EED2026;

const ELEMENT_REGIMES = [
  { label: '298.15 K / 1 bar', T: 298.15, P: 1 },
  { label: '1200 K / 1 bar', T: 1200, P: 1 },
  { label: '2500 K / 10 bar', T: 2500, P: 10 },
];

const MIXTURE_REGIMES = [
  { label: '298.15 K / 1 bar', T: 298.15, P: 1 },
  { label: '700 K / 50 bar', T: 700, P: 50 },
  { label: '1500 K / 0.1 bar', T: 1500, P: 0.1 },
];

const CRYSTAL_KINDS = new Set(['ionic', 'ionic-polyatomic', 'ternary-oxide', 'alloy', 'network']);

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function canonicalEquation(eq) {
  if (!eq || !eq.includes(' → ')) return eq;
  const [lhs, rhs] = eq.split(' → ');
  const sortSide = (side) => side.split(' + ').map(t => t.trim()).sort().join(' + ');
  return `${sortSide(lhs)} → ${sortSide(rhs)}`;
}

function productSignature(result) {
  return (result.products || [])
    .map(p => `${p.formula}:${p.moles.toFixed(6)}:${!!p.leftover}`)
    .sort()
    .join('|');
}

function checkScaling(label, r1, rk, k, issues) {
  if (r1.equation !== rk.equation) {
    issues.push(`${label}: equation changed on ${k}× scaling ("${r1.equation}" vs "${rk.equation}")`);
    return;
  }
  if (Math.abs(r1.thermodynamics.deltaG - rk.thermodynamics.deltaG) > 1e-5 * Math.max(1, Math.abs(r1.thermodynamics.deltaG))) {
    issues.push(`${label}: stoichiometric-unit ΔG changed on ${k}× scaling`);
    return;
  }
  if (typeof r1.thermodynamics.stagedDeltaG === 'number' && typeof rk.thermodynamics.stagedDeltaG === 'number') {
    const expG = r1.thermodynamics.stagedDeltaG * k;
    if (Math.abs(rk.thermodynamics.stagedDeltaG - expG) > 1e-4 * Math.max(1, Math.abs(expG))) {
      issues.push(`${label}: stagedDeltaG did not scale ${k}× (${rk.thermodynamics.stagedDeltaG} vs ${expG})`);
      return;
    }
  } else {
    issues.push(`${label}: missing thermodynamics.stagedDeltaG`);
    return;
  }
  for (const p1 of r1.products || []) {
    const pk = (rk.products || []).find(x => x.formula === p1.formula && !!x.leftover === !!p1.leftover);
    if (!pk || Math.abs(pk.moles - p1.moles * k) > 1e-4 * Math.max(1, p1.moles * k)) {
      issues.push(`${label}: product ${p1.formula} moles failed ${k}× scaling`);
      return;
    }
  }
}

export function runTier5(options = {}) {
  const seed = options.seed ?? FUZZ_SEED;
  const binaryCount = options.binaryCount ?? 300;
  const ternaryCount = options.ternaryCount ?? 100;
  const quaternaryCount = options.quaternaryCount ?? 80;
  const results = [];

  // =========================================================================
  // Part A: Exhaustive 118-element sweep across 3 (T, P) regimes (354 runs)
  // =========================================================================
  for (const reg of ELEMENT_REGIMES) {
    const issues = [];
    let passedCount = 0;

    for (const el of ELEMENTS_TENSOR) {
      const tag = `${el.symbol}@${reg.T}K/${reg.P}bar`;
      const input = { elements: [{ symbol: el.symbol, moles: 1 }], T: reg.T, P: reg.P };
      let res;
      try {
        res = react(input);
      } catch (err) {
        issues.push(`${tag}: threw ${err.message}`);
        continue;
      }

      // Tier 1 audit
      const audit = auditReactionResult(input, res);
      if (!audit.ok) {
        issues.push(`${tag} [T1]: ${audit.issues[0]}`);
        continue;
      }

      // Tier 2 phase continuity
      const expectedPhase = phaseAt(el, reg.T);
      if (res.telemetry?.phaseAtT !== expectedPhase) {
        issues.push(`${tag} [T2 phase]: telemetry=${res.telemetry?.phaseAtT} != phaseAt=${expectedPhase}`);
        continue;
      }

      // Tier 2 scaling invariance (k = 2)
      const scaledInput = { elements: [{ symbol: el.symbol, moles: 2 }], T: reg.T, P: reg.P };
      const res2 = react(scaledInput);
      const scaleIssues = [];
      checkScaling(tag, res, res2, 2, scaleIssues);
      if (scaleIssues.length) {
        issues.push(`${scaleIssues[0]} [T2 scale]`);
        continue;
      }

      passedCount++;
    }

    results.push({
      id: `t5-elements-${Math.round(reg.T)}k`,
      tier: 5,
      category: 'Fuzz Sweep — 118 Elements',
      name: `All 118 elements @ ${reg.label} (Tiers 1–2)`,
      status: issues.length === 0 ? 'pass' : 'fail',
      provenance: 'law',
      detail: issues.length === 0
        ? `118/118 elements passed Tier 1 audit, phaseAt(T) continuity, and 2× scaling invariance.`
        : `${passedCount}/118 passed; ${issues.length} issue(s): ${issues.slice(0, 3).join(' | ')}`,
    });
  }

  // =========================================================================
  // Part B: Deterministic seeded mixture sweep (300 binary + 100 ternary + 80 quaternary)
  // =========================================================================
  const rnd = makeRng(seed);
  const symbols = ELEMENTS_TENSOR.map(e => e.symbol);
  const arityPlan = [
    { arity: 2, label: 'Binary Mixtures (300 seeded)', count: binaryCount, id: 't5-mix-binary' },
    { arity: 3, label: 'Ternary Mixtures (100 seeded)', count: ternaryCount, id: 't5-mix-ternary' },
    { arity: 4, label: 'Quaternary Mixtures (80 seeded)', count: quaternaryCount, id: 't5-mix-quaternary' },
  ];

  let mixCounter = 0;
  for (const group of arityPlan) {
    const t1Issues = [];
    const t2Issues = [];
    const t3Issues = [];
    let okCount = 0;

    for (let idx = 0; idx < group.count; idx++) {
      const reg = MIXTURE_REGIMES[mixCounter % MIXTURE_REGIMES.length];
      mixCounter++;

      const picked = [];
      const used = new Set();
      while (picked.length < group.arity) {
        const sym = symbols[Math.floor(rnd() * symbols.length)];
        if (!used.has(sym)) {
          used.add(sym);
          const moles = 0.5 + Math.floor(rnd() * 4) * 0.5; // {0.5, 1.0, 1.5, 2.0}
          picked.push({ symbol: sym, moles });
        }
      }

      const tag = `${picked.map(x => `${x.symbol}:${x.moles}`).join(',')}@${reg.T}K/${reg.P}bar`;
      const input = { elements: picked, T: reg.T, P: reg.P };

      let res;
      try {
        res = react(input);
      } catch (err) {
        t1Issues.push(`${tag}: react() threw: ${err.message}`);
        continue;
      }

      // --- Tier 1: Hard Physical Laws ---
      const audit = auditReactionResult(input, res);
      if (!audit.ok) {
        t1Issues.push(`${tag}: ${audit.issues[0]}`);
        continue;
      }

      // --- Tier 2: Permutation & Scaling Invariance ---
      const revInput = { elements: [...picked].reverse(), T: reg.T, P: reg.P };
      const resRev = react(revInput);
      if (res.inert !== resRev.inert ||
          res.primary?.formula !== resRev.primary?.formula ||
          canonicalEquation(res.equation) !== canonicalEquation(resRev.equation) ||
          productSignature(res) !== productSignature(resRev) ||
          Math.abs(res.thermodynamics.deltaG - resRev.thermodynamics.deltaG) > 1e-5) {
        t2Issues.push(`${tag} [perm]: fwd(${res.primary?.formula}, "${res.equation}") != rev(${resRev.primary?.formula}, "${resRev.equation}")`);
        continue;
      }

      const scaledInput = { elements: picked.map(e => ({ ...e, moles: e.moles * 2 })), T: reg.T, P: reg.P };
      const resScaled = react(scaledInput);
      const scaleErrs = [];
      checkScaling(tag, res, resScaled, 2, scaleErrs);
      if (scaleErrs.length) {
        t2Issues.push(scaleErrs[0]);
        continue;
      }

      // --- Tier 3: Subsystem Parity, Geometry Routing, & Ellingham Consistency ---
      // 3a. Alloy parity when primary is an alloy
      if (res.primary?.kind === 'alloy') {
        try {
          const ac = parseFormula(res.primary.formula).atomCounts;
          const zs = Object.keys(ac).map(Number);
          const total = zs.reduce((s, z) => s + ac[z], 0);
          const tensors = zs.map(z => ELEMENTS_TENSOR[z - 1]);
          const fracs = zs.map(z => ac[z] / total);
          const rep = alloyReport(tensors, fracs);
          const perAtom = res.primary.deltaH / total;
          if (!Number.isFinite(rep.deltaHmix) || Math.abs(rep.deltaHmix - perAtom) > 1e-6) {
            t3Issues.push(`${tag} [alloy parity]: alloyReport=${rep.deltaHmix} != primary.deltaH/n=${perAtom}`);
            continue;
          }
        } catch (err) {
          t3Issues.push(`${tag} [alloy parity]: ${err.message}`);
          continue;
        }
      }

      // 3b. Crystal routing contract
      if (res.primary && CRYSTAL_KINDS.has(res.primary.kind)) {
        if (res.primary.geometry?.mode !== 'crystal') {
          t3Issues.push(`${tag} [routing]: ${res.primary.formula} (${res.primary.kind}) routed to mode=${res.primary.geometry?.mode}`);
          continue;
        }
      }

      // 3c. Fast Ellingham basis & T0 value consistency
      const sw = sweepEllingham({ elements: picked, P: reg.P }, { tMin: reg.T, tMax: reg.T + 1000, steps: 6 });
      if (sw.normMode !== 'per-O2' && sw.normMode !== 'per-atom') {
        t3Issues.push(`${tag} [ellingham]: invalid normMode ${sw.normMode}`);
        continue;
      }
      let ellBad = false;
      for (const c of sw.curves) {
        if (!c.values.every(Number.isFinite)) {
          t3Issues.push(`${tag} [ellingham]: non-finite curve values for ${c.formula}`);
          ellBad = true;
          break;
        }
        const cand = res.candidates.find(x => x.formula === c.formula)
          || res.products.find(x => x.formula === c.formula && !x.leftover);
        if (cand && Number.isFinite(cand.deltaG)) {
          const expected = cand.deltaG * c.normFactor;
          if (Math.abs(c.values[0] - expected) > 0.25) {
            t3Issues.push(`${tag} [ellingham]: ${c.formula} @ ${reg.T}K curve=${c.values[0].toFixed(2)} vs react=${expected.toFixed(2)}`);
            ellBad = true;
            break;
          }
        }
      }
      if (ellBad) continue;

      okCount++;
    }

    const totalIssues = t1Issues.length + t2Issues.length + t3Issues.length;
    const sample = [...t1Issues.slice(0, 2), ...t2Issues.slice(0, 2), ...t3Issues.slice(0, 2)];
    results.push({
      id: group.id,
      tier: 5,
      category: 'Fuzz Sweep — Seeded Mixtures',
      name: `${group.label} across 3 (T, P) regimes (Tiers 1–3)`,
      status: totalIssues === 0 ? 'pass' : 'fail',
      provenance: 'law',
      detail: totalIssues === 0
        ? `${okCount}/${group.count} mixtures passed all Tier 1 (conservation/geometry/charge/2nd law), Tier 2 (permutation/scaling), and Tier 3 (parity/routing/Ellingham) checks.`
        : `${okCount}/${group.count} passed (T1:${t1Issues.length} T2:${t2Issues.length} T3:${t3Issues.length}): ${sample.join(' | ')}`,
    });
  }

  return results;
}
