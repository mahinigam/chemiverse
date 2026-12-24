#!/usr/bin/env node
// tests/verify/verify.mjs
// ============================================================================
// Chemiverse 5-Tier Scientific Verification CLI Gate.
//
// Usage:
//   node tests/verify/verify.mjs [options]
//
// Options:
//   --json                 Emit raw JSON report to stdout (suppress scorecard)
//   --out <path>           Write JSON report to <path> (default: tests/verify/last-report.json)
//   --no-write             Skip writing JSON report file
//   --tier <1|2|3|4|5,...> Run a subset of verification tiers (1..5)
//   --strict-gaps          Exit non-zero on KNOWN_GAP items as well as hard failures
//   -h, --help             Show this help message
// ============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runVerification } from '../../js/engine/verify/runner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DEFAULT_OUT = path.join(REPO_ROOT, 'tests', 'verify', 'last-report.json');

function printHelp() {
  process.stdout.write(
`Chemiverse 5-Tier Scientific Verification Gate

Usage:
  node tests/verify/verify.mjs [options]

Options:
  --json                   Emit raw JSON report to stdout (suppress scorecard)
  --out <path>             Write JSON report to <path> (default: tests/verify/last-report.json)
  --no-write               Skip writing JSON report file
  --tier <1|2|3|4|5,...>   Run selected tiers only (comma-separated, 1..5)
  --strict-gaps            Exit non-zero when KNOWN_GAP items are present
  -h, --help               Show this help message
`
  );
}

function parseTiers(raw) {
  if (!raw) throw new Error('--tier requires a value (e.g. --tier 1,2,3)');
  const parts = String(raw).split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error('--tier requires at least one tier number (1..5)');
  const tiers = [];
  for (const p of parts) {
    if (!/^[1-5]$/.test(p)) {
      throw new Error(`Invalid tier "${p}". Expected integer in 1..5.`);
    }
    const n = Number(p);
    if (!tiers.includes(n)) tiers.push(n);
  }
  return tiers.sort((a, b) => a - b);
}

function parseArgs(argv) {
  const opts = {
    json: false,
    out: DEFAULT_OUT,
    noWrite: false,
    tiers: [1, 2, 3, 4, 5],
    strictGaps: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--no-write') {
      opts.noWrite = true;
    } else if (arg === '--strict-gaps') {
      opts.strictGaps = true;
    } else if (arg === '--out') {
      const next = argv[++i];
      if (!next || next.startsWith('--')) throw new Error('--out requires a file path');
      opts.out = path.resolve(process.cwd(), next);
    } else if (arg.startsWith('--out=')) {
      const val = arg.slice('--out='.length);
      if (!val) throw new Error('--out= requires a file path');
      opts.out = path.resolve(process.cwd(), val);
    } else if (arg === '--tier') {
      const next = argv[++i];
      opts.tiers = parseTiers(next);
    } else if (arg.startsWith('--tier=')) {
      opts.tiers = parseTiers(arg.slice('--tier='.length));
    } else {
      throw new Error(`Unknown CLI flag: ${arg}`);
    }
  }

  return opts;
}

const STATUS_TAG = {
  pass: 'PASS',
  warn: 'WARN',
  gap: 'GAP ',
  fail: 'FAIL',
};

function padRight(str, len) {
  const s = String(str);
  return s.length >= len ? s : s + ' '.repeat(len - s.length);
}

function padLeft(str, len) {
  const s = String(str);
  return s.length >= len ? s : ' '.repeat(len - s.length) + s;
}

function formatScorecard(report, opts) {
  const lines = [];
  const hr = '═'.repeat(78);
  const thinHr = '─'.repeat(78);

  lines.push(hr);
  lines.push(`CHEMIVERSE 5-TIER SCIENTIFIC VERIFICATION SCORECARD (${report.schema})`);
  lines.push(
    `Generated: ${report.generatedAt} · Elapsed: ${report.elapsedMs} ms · Tiers: [${report.tiers.map(t => t.tier).join(', ')}]`,
  );
  if (opts.noWrite) {
    lines.push('Report File: skipped (--no-write)');
  } else {
    lines.push(`Report File: ${path.relative(REPO_ROOT, opts.out) || opts.out}`);
  }
  lines.push(hr);

  // Category Breakdown Table
  lines.push('');
  lines.push('CATEGORY BREAKDOWN');
  lines.push(thinHr);
  lines.push(`${padRight('Category', 34)}  ${padLeft('PASS', 6)}  ${padLeft('WARN', 6)}  ${padLeft('GAP', 6)}  ${padLeft('FAIL', 6)}`);
  lines.push(thinHr);

  for (const [cat, counts] of Object.entries(report.categories)) {
    lines.push(
      `${padRight(cat, 34)}  ${padLeft(counts.pass, 6)}  ${padLeft(counts.warn, 6)}  ${padLeft(counts.gap, 6)}  ${padLeft(counts.fail, 6)}`,
    );
  }
  lines.push(thinHr);
  const s = report.summary;
  lines.push(
    `${padRight('TOTAL', 34)}  ${padLeft(s.pass, 6)}  ${padLeft(s.warn, 6)}  ${padLeft(s.gap, 6)}  ${padLeft(s.fail, 6)}   (hardFail=${s.hardFail})`,
  );

  // Per-Tier Breakdown
  for (const tierObj of report.tiers) {
    lines.push('');
    lines.push(hr);
    lines.push(tierObj.title.toUpperCase());
    lines.push(thinHr);

    if (tierObj.tier === 4) {
      const buckets = [
        { key: 'Reference Benchmarks', label: '1. Reference Benchmarks (provenance: reference)' },
        { key: 'Model Estimates', label: '2. Model Estimates (provenance: estimated)' },
        { key: 'Known Model Gaps', label: '3. Known Model Gaps (provenance: KNOWN_GAP / xfail)' },
      ];
      for (const bucket of buckets) {
        const items = tierObj.results.filter(r => r.category === bucket.key);
        if (!items.length) continue;
        const c = report.categories[bucket.key] || { pass: 0, warn: 0, gap: 0, fail: 0 };
        lines.push(`  ${bucket.label}  [pass:${c.pass} warn:${c.warn} gap:${c.gap} fail:${c.fail}]`);
        for (const r of items) {
          const tag = STATUS_TAG[r.status] || r.status.toUpperCase();
          lines.push(`    [${tag}] ${r.id} — ${r.name}`);
          if (r.status !== 'pass' || bucket.key !== 'Reference Benchmarks') {
            lines.push(`           ${r.detail}`);
            if (r.source) lines.push(`           Source: ${r.source}`);
          }
        }
      }
    } else {
      if (tierObj.tier === 5) {
        lines.push('  Sweep Coverage: 354 element runs (118 × 3 regimes) + 480 seeded mixture runs (300 binary, 100 ternary, 80 quaternary)');
      }
      for (const r of tierObj.results) {
        const tag = STATUS_TAG[r.status] || r.status.toUpperCase();
        lines.push(`  [${tag}] ${r.id} — ${r.name}`);
        lines.push(`         ${r.detail}`);
      }
    }
  }

  // Highlight any failures or warnings
  const issues = [];
  for (const tierObj of report.tiers) {
    for (const r of tierObj.results) {
      if (r.status === 'fail' || r.status === 'warn') {
        issues.push(r);
      }
    }
  }
  if (issues.length > 0) {
    lines.push('');
    lines.push(hr);
    lines.push('FAILURES & WARNINGS');
    lines.push(thinHr);
    for (const r of issues) {
      lines.push(`  [${STATUS_TAG[r.status] || r.status.toUpperCase()}] (Tier ${r.tier} · ${r.category}) ${r.id}: ${r.detail}`);
    }
  }

  const gateOk = s.hardFail === 0 && (!opts.strictGaps || s.gap === 0);
  lines.push('');
  lines.push(hr);
  lines.push(
    `GATE RESULT: ${gateOk ? 'PASS' : 'FAIL'} · pass=${s.pass} warn=${s.warn} gap=${s.gap} fail=${s.fail} hardFail=${s.hardFail}${opts.strictGaps ? ' (strict-gaps=ON)' : ''}`,
  );
  lines.push(hr);

  return lines.join('\n') + '\n';
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`Error: ${err.message}\n`);
    process.exit(1);
  }

  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  let report;
  try {
    report = runVerification({ tiers: opts.tiers, strictGaps: opts.strictGaps });
  } catch (err) {
    process.stderr.write(`Verification runner failed: ${err?.stack || err?.message || err}\n`);
    process.exit(1);
  }

  if (!opts.noWrite) {
    try {
      fs.mkdirSync(path.dirname(opts.out), { recursive: true });
      fs.writeFileSync(opts.out, JSON.stringify(report, null, 2) + '\n', 'utf8');
    } catch (err) {
      process.stderr.write(`Failed to write report to ${opts.out}: ${err.message}\n`);
      process.exit(1);
    }
  }

  if (opts.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    process.stdout.write(formatScorecard(report, opts));
  }

  const ok = report.summary.hardFail === 0 && (!opts.strictGaps || report.summary.gap === 0);
  process.exit(ok ? 0 : 1);
}

main();
