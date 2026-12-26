# Chemiverse

<p align="center">
  <a href="https://chemiverse-fawn.vercel.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./assets/chemiverse-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./assets/chemiverse-light.svg" />
      <img alt="chemiverse — adaptive editorial SVG plate" src="./assets/chemiverse-light.svg" width="100%" />
    </picture>
  </a>
</p>

**First-principles periodic system, universal reaction simulator, and 3D molecular/crystal instrument — built in plain ES modules with zero build step.**

Stage any combination of elements (or type a formula/equation directly), adjust temperature (`1–6000 K`) and pressure (`0.1–100 bar`), and Chemiverse derives candidate species from element property tensors, minimizes Gibbs energy under exact atom conservation, balances the equation with exact rational arithmetic, plots normalized Ellingham `ΔG(T)` curves, audits every result live, and renders the resulting molecule or crystal in 3D.

![Chemiverse Periodic System — Risograph Press](docs/assets/homepage.jpg)

---

## Who Uses Chemiverse & How It Helps

| User Group | How You Use It | Concrete Benefit / Output |
|---|---|---|
| **Students & Self-Learners** | Scrub `T` (`1–6000 K`) and `P` (`0.1–100 bar`) with `LIVE: ON`; step through the 5 **Explainer Stories**; switch between `INSPECT` and `STAGE` modes on touchscreens. | Watch phase dots flip live across all 118 elements, see *why* `Xe + F₂` unlocks above `~540 K` while `Ar + F₂` stays inert, observe Le Chatelier pressure rescue on Haber–Bosch at `700 K`, and inspect Bohr shells or 3D VSEPR/crystal structures side by side. |
| **Educators & Course Authors** | Build an experiment in the crucible, click **Copy Link** (`#mix=...&T=...&P=...&sc=...`), and share the exact URL hash; use the collapsible 17 reference loadings and live audit badge in class. | Zero-setup shareable demonstrations that always load the exact staged moles, temperature, pressure, and supercell size — with explicit `reference` vs. `estimated` provenance so students learn model boundaries honestly. |
| **Materials Scientists & Metallurgists** | Enter alloys (`Ni:1,Ti:1`, `Fe:1,Cr:1,Ni:1,C:0.1`, Cantor alloy) or oxide/reduction systems (`Fe + C + O`, `BaTiO₃`, `MgAl₂O₄`, `YBa₂Cu₃O₇`). | Normalized **Ellingham `ΔG(T)` SVG charts** (`kJ/mol O₂` for oxides, `kJ/mol atom` otherwise) with crossover temperatures and leader labels, Miedema mixing enthalpies, Hume–Rothery phase selection (`BCC`/`FCC`/`HCP`/`B2`), and prototype crystal supercells (`tenorite`, `α-quartz`, `perovskite`, `spinel`, `olivine`, `YBCO`). |
| **Chemists & Sanity-Checkers** | Type formulas, equations, or hydrates (`Fe + O2`, `H2SO4`, `2 H2 + O2`, `CaSO4·0.5H2O`) into the crucible input bar; click runner-up candidates to compare against the winner. | Exact smallest whole-number balanced equations (`8H₂ + S₈ + 16O₂ → 8H₂SO₄`), explicit leftover accounting, `ΔH` / `ΔS` / `ΔG` / `K`, Davies/Marcus/α-speciation aqueous metadata (`result.aqueous`), and downloadable **`.xyz`**, **`.json`**, and **`.png`** exports. |
| **Developers & Researchers** | Run `npm test` and `npm run verify`; inspect pure ES-module verification invariants in `js/engine/verify/`. | A reproducible **5-tier Scientific Verification System** (`chemiverse.verify.v1`) outputting categorized terminal and JSON scorecards across physical laws, differential symmetries, cross-module parity, literature benchmarks, and 834 exhaustive fuzz sweeps. |

---

## Core Outputs & Capabilities

- **Exact Balanced Equations** — Rational-arithmetic balancing with leftover reactants reported separately rather than hidden as spectators.
- **Thermodynamics at `(T, P)`** — `ΔH`, `ΔS`, `ΔG`, `K`, and spontaneity regime, backed by reference data (`data/thermo.js`), **NIST-JANAF Shomate `ΔCp(T)`** polynomials (`data/shomate.js`), and ideal-gas pressure shifts (`Δν_gas · R · T · ln P`).
- **Ellingham `ΔG(T)` Explorer** — Inline Risograph SVG curves normalized per mol `O₂` (oxides) or per mol atom (non-oxides), with a live `currentT` marker and collision-avoiding crossover labels.
- **Interactive 3D Viewport** — Ball-and-stick and space-filling Three.js views for VSEPR molecules (including BFS oxyacid placement) and crystal supercells (`1×1×1` to `3×3×3`), plus runner-up 3D previews.
- **Exports & State Persistence** — `.xyz` coordinates, structured `.json` reaction dumps, `.png` viewport snapshots, shareable `#mix=...` URLs, undo stack, and 6-item recent-runs history.
- **Live Scientific Audit Badge** — Runs Tier 1–3 checks on every displayed reaction in the browser (`#reaction-audit-badge`) and surfaces explicit `reference` vs. `estimated` provenance.
- **Two Adaptive Print Editions** — Risograph Press `riso-day` (default peach-parchment) and `riso-indigo` (darkroom plum), persisted in `localStorage`.

---

## Quick Start

Chemiverse uses plain ES modules and a module Web Worker, so serve it over HTTP (no build step required):

```bash
npm run serve    # serves http://127.0.0.1:8123
```

### Verification & Tests

```bash
npm test                                     # 42-check regression & conservation suite
npm run verify                               # 5-tier verification gate + writes tests/verify/last-report.json
npm run verify -- --json --no-write          # CI machine-readable JSON scorecard
npm run verify -- --strict-gaps              # Fail on any KNOWN_GAP entry as well
```

Latest verified status: **`GATE RESULT: PASS · pass=65 warn=0 gap=0 fail=0 hardFail=0 (strict-gaps=ON)`** (`~1.9 s`).

---

## Documentation

Deep technical documentation lives under `docs/`:

- **[Architecture & UI System](docs/architecture.md)** — Repository layout, `react()` execution pipeline, Web Worker lifecycle, Risograph Press design system, and accessibility.
- **[Thermodynamics & Solvers](docs/thermodynamics.md)** — Data precedence, NIST-JANAF Shomate `ΔCp(T)` integration, Le Chatelier pressure term, Gibbs simplex LP, exact rational balancing, Ellingham normalization, and aqueous Davies/Marcus/α-speciation model.
- **[Bonding & 3D Geometry](docs/bonding-and-geometry.md)** — van Arkel–Ketelaar triangle, Miedema alloy physics, noble-gas kinetic barriers, Thomson/VSEPR + BFS oxyacid placement, and all crystal lattice prototypes (`tenorite`, `α-quartz`, `perovskite`, `spinel`, `olivine`, `YBCO`, etc.).
- **[5-Tier Scientific Verification](docs/verification.md)** — Every tier (Laws, Differential/Symmetry, Cross-Subsystem Parity, Reference/Estimate Benchmarks, 834-case Fuzz Sweep), CLI flags, exit codes, and the live in-app audit badge.
- **[Scientific References & Standards](docs/references.md)** — Published databases, constants, and peer-reviewed papers grounding Chemiverse's models and benchmarks.
