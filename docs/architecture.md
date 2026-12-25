# Architecture & UI System

Chemiverse is a **zero-build-step plain ES module** web application. It has no bundler, no transpiler, and no framework runtime dependencies — only static HTML, CSS, ES modules, and Three.js (loaded in `index.html` for the 3D viewport).

---

## Repository Layout

```text
index.html                              Main instrument shell & markup
css/style.css                           Risograph Press styles & responsive grid
design-os/
  DESIGN_SOUL.md                        4-ink print design system directive
  tokens.css                            Adaptive mood tokens (riso-day / riso-indigo)
  living-field.js                       Animated orbital disc & stipple substrate
  kinetic-primitives.js                 Typography / progress / optional foley helpers
data/
  elements_tensor.js                    118-element property tensor dataset
  elements.js                           Curated element display metadata
  thermo.js                             Reference ΔH_f° & S° table (298.15 K, 1 bar)
  shomate.js                            NIST-JANAF Shomate Cp(T) polynomials
  reactions.js                          Legacy file (unused by ES module app)
js/
  app.js                                UI controller, worker lifecycle, live audit badge
  molecule3d.js                         Three.js Bohr / molecule / crystal renderer
  reaction-engine.js                    Legacy file (unused by ES module app)
  ui/
    mixParser.js                        Formula, equation, hydrate & mix string parser
    exportUtils.js                      XYZ, JSON & PNG export utilities
    ellinghamChart.js                   Inline SVG Ellingham ΔG(T) chart renderer
    stories.js                          5 curated interactive explainer stories
    urlState.js                         URL hash share-state & 6-run localStorage history
  engine/
    reactor.js                          Public react() orchestrator & result shape
    worker.js                           Module Web Worker entry (sync fallback in app.js)
    formula.js                          Formula parsing, stoichiometry & formatting
    species.js                          Elemental, binary, polyatomic & phase helpers
    rational.js                         Exact rational arithmetic for integer balancing
    nullSpaceBalancer.js                Stoichiometric null-space balancer helper
    physics/
      electronicConfig.js               Slater Z_eff, IE, ionic radii, derived tensors
      quantumNuance.js                  Relativistic effects, inert pair & canonical phaseAt
    bonding/
      vanArkelKetelaar.js               Ionic / covalent / metallic triangle fractions
      humeRothery.js                    Miedema mixing enthalpy & alloy structure rules
      nobleGasBarrier.js                Kinetic barriers & onset T for noble-gas compounds
    thermodynamics/
      candidateGenerator.js             Binary, polyatomic, alloy & ternary oxide enumeration
      energyEstimator.js                Reference, Shomate, Born–Haber, Miedema & Lux–Flood
      gibbsMinimizer.js                 Constrained simplex LP Gibbs energy minimizer
      ellingham.js                      Normalized ΔG(T) sweep & crossover detector
      aqueous.js                        Davies activity, Marcus hydration & α-speciation
    geometry/
      thomsonVsepr.js                   Thomson-point VSEPR & BFS oxyacid placement
      molecularGraph.js                 Molecular bonding graph builder
      crystalLattice.js                 Unit-cell & supercell crystal lattice generators
    verify/
      invariants.js                     Tiers 1–3 laws + live auditReactionResult()
      benchmarks.js                     Tier 4 provenance-banded reference & model checks
      fuzzSweep.js                      Tier 5 deterministic 118-element & mixture sweeps
      runner.js                         chemiverse.verify.v1 scorecard aggregator
tests/
  engine.test.mjs                       42-check regression & conservation suite
  smoke.mjs                             Basic smoke script
  verify/
    verify.mjs                          CLI verification gate (`npm run verify`)
    last-report.json                    Latest structured JSON verification report
```

---

## Execution Pipeline (`react()`)

1. **Validate & Normalize Inputs** — Rejects invalid domain inputs (`T ≤ 0`, `P ≤ 0`, `moles ≤ 0`, `NaN`, non-finite values). Converts element symbols and formulas into exact standard-state species inventories (e.g., H₂, N₂, O₂, F₂, Cl₂, P₄, S₈, or condensed elemental states).
2. **Derive Element Tensors** — Expands each element into its full electronic and physical property tensor via `deriveTensor()`.
3. **Enumerate Candidates** — Generates charge-neutral binary salts/molecules, polyatomic compounds (OH⁻, CO₃²⁻, NO₃⁻, SO₄²⁻, PO₄³⁻, NH₄⁺, …), metal solid-solution/intermetallic alloys, noble-gas compounds (with kinetic barriers), and ternary oxides (`ABO₃`, `AB₂O₄`, `A₂BO₄`, `YBa₂Cu₃O₇`).
4. **Evaluate Thermodynamics** — Computes `ΔH_f`, `ΔS_f`, and `ΔG_f` at `(T, P)` using reference data + NIST-JANAF Shomate `ΔCp(T)` where available, ideal-gas pressure terms (`Δν_gas · R · T · ln P`), and documented first-principles estimators otherwise (tagged `estimated: true`).
5. **Minimize Gibbs Energy** — Dense simplex LP minimizes `Σ nᵢ · ΔG_f,i` under exact atom conservation, with unreacted elemental states included as candidate channels so the solver determines reaction extent and leftovers automatically.
6. **Balance Exactly** — Converts amounts to exact rationals, scales by LCM of denominators, reduces by GCD, and omits unconsumed spectators from the displayed equation.
7. **Assign Bonding, Geometry & Aqueous Summary** — Computes van Arkel–Ketelaar bond character, builds either a VSEPR molecule or crystal supercell, and attaches `result.aqueous` when an aqueous/hydrate species is involved.
8. **Audit Live** — The UI runs `auditReactionResult()` from `js/engine/verify/invariants.js` on every displayed result to drive the live `#reaction-audit-badge`.

---

## Web Worker Lifecycle

`js/app.js` runs `react()` inside a module Web Worker (`js/engine/worker.js`) so scrubbing temperature or pressure stays responsive. Timeouts and worker crashes terminate the worker and reject pending jobs cleanly (falling back synchronously only for worker failures); normal engine validation errors are rethrown without killing a healthy worker.

---

## UI System — Risograph Press

- **4-Ink Palette:** Warm peach-parchment (`#E9C9A9`), knock-out cream (`#F6E2CC`), terracotta coral (`#DF7D53`), dusty rose-mauve (`#A86457`), and midnight indigo (`#28194E`) for text, borders, and hard offset drop shadows.
- **Two Editions:** `riso-day` (default daylight peach) and `riso-indigo` (inverted darkroom plum `#1E1438`), persisted in `localStorage`.
- **Typography:** `Fraunces` (display titles & balanced equations), `DM Sans` (body prose & UI controls), and `JetBrains Mono` (`tabular-nums` for numbers, formulas, properties, and telemetry).
- **Texture & Depth:** Subtle SVG fractal-noise cotton-rag paper grain overlay with crisp hard offset shadows instead of blur glassmorphism.
- **Accessibility:** Keyboard shortcuts (`/` or `Cmd/Ctrl+K` to search outside form fields, `Esc` to clear/close, `C` to compute), modal focus trapping, `aria-live` announcements, `aria-pressed` states, and full `prefers-reduced-motion` support.
