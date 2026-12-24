// js/engine/verify/runner.js
// ============================================================================
// Chemiverse 5-Tier Scientific Verification Runner (Pure ES Module).
// Produces the structured `chemiverse.verify.v1` JSON report.
// ============================================================================

import { runTier1, runTier2, runTier3 } from './invariants.js';
import { runTier4 } from './benchmarks.js';
import { runTier5 } from './fuzzSweep.js';

const TIER_DEFS = new Map([
  [1, { title: 'Tier 1 — Hard Physical Laws (Zero Tolerance)', run: () => runTier1() }],
  [2, { title: 'Tier 2 — Differential, Symmetry & Phase Laws', run: () => runTier2() }],
  [3, { title: 'Tier 3 — Cross-Subsystem Self-Consistency', run: () => runTier3() }],
  [4, { title: 'Tier 4 — Ground-Truth Reference & Provenance Suite', run: () => runTier4() }],
  [5, { title: 'Tier 5 — Exhaustive 118-Element & Seeded Mixture Fuzzing', run: () => runTier5() }],
]);

/**
 * Run selected verification tiers and emit a `chemiverse.verify.v1` report.
 *
 * @param {{ tiers?: number[], strictGaps?: boolean, fuzzOptions?: object }} [options]
 */
export function runVerification({ tiers = [1, 2, 3, 4, 5], strictGaps = false, fuzzOptions } = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const requested = [...new Set((tiers || [1, 2, 3, 4, 5]).map(Number).filter(n => TIER_DEFS.has(n)))].sort((a, b) => a - b);

  const tierReports = [];
  const categories = {};
  const summary = { pass: 0, warn: 0, gap: 0, fail: 0, hardFail: 0 };

  for (const tierNum of requested) {
    const def = TIER_DEFS.get(tierNum);
    const results = tierNum === 5 && fuzzOptions ? runTier5(fuzzOptions) : def.run();

    for (const r of results) {
      const cat = r.category || 'Uncategorized';
      if (!categories[cat]) categories[cat] = { pass: 0, warn: 0, gap: 0, fail: 0 };
      const st = r.status;
      if (st === 'pass' || st === 'warn' || st === 'gap' || st === 'fail') {
        summary[st]++;
        categories[cat][st]++;
      }
      if (st === 'fail' && r.provenance !== 'KNOWN_GAP') {
        summary.hardFail++;
      } else if (strictGaps && (st === 'gap' || r.provenance === 'KNOWN_GAP')) {
        summary.hardFail++;
      }
    }

    tierReports.push({
      tier: tierNum,
      title: def.title,
      results,
    });
  }

  const elapsedMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(2));

  return {
    schema: 'chemiverse.verify.v1',
    generatedAt: new Date().toISOString(),
    elapsedMs,
    summary,
    categories,
    tiers: tierReports,
  };
}
