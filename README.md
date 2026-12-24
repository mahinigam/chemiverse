# Chemiverse — Periodic System & Universal Reaction Instrument

A first-principles chemistry engine and instrument UI. Stage any combination of
elements, and the reactor derives products from element property tensors,
minimises Gibbs energy under exact atom conservation, balances the equation with
rational arithmetic, and renders the resulting molecule or crystal in 3D.

No reaction lookup table decides the products. Reference formation data is used
where it exists; everything else is computed from electronic structure and bond
models and is labelled **estimated**.

---

## What it does

### 1. The periodic system
- All 118 elements from a curated tensor: configuration, Slater effective
  nuclear charge, Allen and Pauling electronegativity, ionization energies,
  electron affinity, radii, oxidation states, phase data.
- Live thermal regime from 1 K to 6000 K, with state dots updating from melting
  and boiling points.
- Search by name, symbol, or atomic number; filter by category.
- Element inspector with an animated Bohr shell model and the elemental
  standard-state crystal/molecule, plus 21 physical properties.

### 2. The reaction crucible
- Stage one or more elements with real molar amounts.
- Temperature (1–6000 K), pressure (log scale), and supercell size controls.
- Produces a conventional balanced equation, products with phases and
  provenance, Gibbs/enthalpy/entropy state, equilibrium constant, bonding
  regime, VSEPR or lattice geometry, candidate ranking, kinetic exclusions, and
  quantum telemetry.
- Excess elemental reactant is reported as **leftover** and is not written into
  the equation as a spectator.
- Runs in a module worker with a synchronous fallback, so a worker failure does
  not break the result.

### 3. The 3D viewport
- VSEPR molecules from a Thomson-point domain solver, with lone-pair
  compression to the target angle.
- Crystal supercells: BCC, FCC, HCP, B2 (CsCl-type), diamond cubic, zincblende,
  rock salt, CsCl, fluorite, and perovskite.
- Ball-and-stick and space-filling modes, orbit/zoom, auto-rotation, camera
  reset. A WebGL failure shows a fallback without invalidating the chemistry.

---

## Engine architecture

| Subsystem | Responsibility | Main modules |
|---|---|---|
| **A — Element tensors** | Immutable, derived element properties | `data/elements_tensor.js`, `js/engine/physics/electronicConfig.js` |
| **E — Quantum nuance** | Relativistic contraction, inert-pair penalty, optical edge, ionic potential, polarizing power | `js/engine/physics/quantumNuance.js` |
| **C — Bonding continuum** | van Arkel–Ketelaar ionic/covalent/metallic fractions, Hume-Rothery alloys, noble-gas barriers | `js/engine/bonding/` |
| **B — Thermodynamics** | Candidate enumeration, constrained Gibbs minimisation, exact rational balancing | `js/engine/thermodynamics/`, `js/engine/formula.js` |
| **D — Geometry** | Thomson/VSEPR molecules and crystal lattice builders | `js/engine/geometry/` |
| **Orchestration** | Public `react()` API and result shape | `js/engine/reactor.js` |
| **Verification** | 5-tier physical invariants, Tier 4 benchmarks, Tier 5 fuzzing | `js/engine/verify/` |
| **Worker** | Off-main-thread computation | `js/engine/worker.js` |

### How a reaction is computed

1. **Normalise the inventory.** Element symbols become standard-state species
   (H₂, N₂, O₂, F₂, Cl₂, P₄, S₈, or the metallic solid/liquid). Formula inputs
   are parsed into exact atom counts.
2. **Derive tensors.** Each element is expanded into the full property tensor
   used by the rest of the engine.
3. **Enumerate candidates.** Binary charge combinations come from allowed
   oxidation states, filtered so a cation is not more electronegative than its
   anion. Polyatomic ions (OH⁻, CO₃²⁻, NO₃⁻, SO₄²⁻, PO₄³⁻, …) are built from
   composition and charge balancing. Metal mixtures produce solid-solution and
   intermetallic candidates. Noble-gas compounds face a kinetic barrier.
4. **Minimise Gibbs energy.** A dense simplex solves the constrained linear
   program: minimise Σ nᵢ·ΔG_f,i subject to atom conservation. Unreacted
   element channels are included as candidates, so the solver decides the
   extent of reaction rather than a rule.
5. **Balance exactly.** Product and leftover amounts are converted to exact
   rationals, scaled by the LCM of denominators, and reduced by their GCD.
   The displayed equation uses only the consumed reactants.
6. **Assign bonding and geometry.** The primary product gets a
   van Arkel–Ketelaar bond character, then either a VSEPR solve or a crystal
   lattice built from ionic/metallic radii and the predicted structure type.
7. **Report provenance.** Reference formation data is used where available;
   model output is flagged `estimated`. Kinetically excluded species are listed
   with their barrier and onset temperature.

---

## Benchmarks

These are actual engine outputs. The regression suite covers the key products,
geometries, and atom conservation.

| Loading | Result | ΔG (kJ) | Geometry |
|---|---|---|---|
| 2 H₂ + O₂ | 2 H₂O | −474.2 | Bent, 104.5° |
| 2 Na + Cl₂ | 2 NaCl | −768.4 | Rock salt, coord. 6 |
| Ti + O₂ | TiO₂ | −890.5 | Rock salt |
| 4 Fe + 3 O₂ | 2 Fe₂O₃ | −1471.7 | Rock salt |
| 2 Ca + 2 C + 3 O₂ | 2 CaCO₃ | −2267.0 | Rock salt (polyatomic) |
| 8 H₂ + S₈ + 16 O₂ | 8 H₂SO₄ | −5519.5 | Tetrahedral molecule |
| N₂ + 3 H₂ | 2 NH₃ | −32.8 | Trigonal pyramidal, 107° |
| C + 2 H₂ | CH₄ | −50.7 | Tetrahedral, 109.5° |
| C + O₂ | CO₂ | −394.4 | Linear, 180° |
| Xe + F₂ at 700 K | XeF₂ | −5.0 | Linear, metastable |
| Xe + F₂ at 298 K | no reaction | — | kinetic exclusion |
| Ar + F₂ | no reaction | — | inert |
| Ni + Ti | NiTi | −1.7 | Ordered B2, coord. 8 |
| Co + Cr + Fe + Mn + Ni | CoCrFeMnNi | −4.0 | FCC solid solution |
| Ga + As | GaAs | −76.5 | Zincblende, coord. 4 |
| Na | no reaction (elemental BCC shown) | — | BCC metal |

Equations are displayed with the smallest whole-number coefficients, so sulfate
appears as `8H₂ + S₈ + 16O₂ → 8H₂SO₄` rather than a fractional `⅛ S₈`.

---

## Data provenance and honesty

- **Reference data** lives in `data/thermo.js` (standard formation enthalpy and
  entropy). When a species has a reference entry, it is used directly.
- **Estimated data** comes from bond-enthalpy summation, Born–Haber cycles with
  Kapustinskii lattice enthalpy, or regular-solution alloy models. Every
  estimated species is marked in the UI.
- **Noble gases** are not blanket-inert. A kinetic barrier is computed from
  ionization energy and partner electron affinity; XeF₂ becomes accessible
  around 540 K, while ArF₂ remains excluded at ordinary temperatures.
- **Inert results** mean no candidate lowers the Gibbs energy at the staged
  conditions. The element inventory is preserved and shown as leftover.

### Known limitations

- Ternary and quaternary oxides are not predicted as single phases. A Y–Ba–Cu–O
  loading produces the separate binary oxides, not YBCO. This is a deliberate
  consequence of the candidate model, not a hidden lookup.
- Intermetallics whose regular-solution mixing enthalpy is positive may be
  missed. For example, U–Fe is reported as inert at 298 K even though UFe₂
  exists; the model does not include a full Miedema compound-formation term.
- Reaction rates, solvents, electrochemistry, pH, and solid-state diffusion
  kinetics are outside the current model.
- Crystal structures are heuristic predictions from radius ratios, VEC, and
  bonding character — not refined crystallographic data.
- The UI supports click-to-stage and search-to-stage; it does not implement
  drag-and-drop.

---

## Run it

The app is plain ES modules with no build step. It must be served over HTTP
because it uses a module worker.

```bash
# from the repository root
python3 -m http.server 8123
# then open http://localhost:8123
```

Any static server works (`npx serve`, `caddy file-server`, etc.).

### Tests & Scientific Verification

Run the regression suite:

```bash
npm test
# or: node tests/engine.test.mjs
```

Run the 5-tier scientific verification gate (writes `tests/verify/last-report.json`):

```bash
npm run verify
# or: node tests/verify/verify.mjs [--json] [--tier 1,2,3] [--strict-gaps] [--out <path>] [--no-write]
```

The verification runner (`js/engine/verify/`) enforces five tiers:
1. **Tier 1 — Hard Physical Laws**: 3-way atom conservation, geometry element/stoichiometry & 3D coordinate fidelity, formal charge neutrality (`Σ qᵢnᵢ = 0`), Second Law (`ΔG_rxn ≤ 0` unless `metastable`), and domain/numerical sanity.
2. **Tier 2 — Differential, Symmetry & Phase Laws**: Le Chatelier pressure shifts, Gibbs–Helmholtz temperature slopes, `[A, B] ≡ [B, A]` permutation invariance, `k×` extensive/intensive scaling invariance, and 118-element phase continuity across `T_m` and `T_b`.
3. **Tier 3 — Cross-Subsystem Parity**: `alloyReport` vs `estimateAlloyThermo`, Ellingham basis & `ΔG(Tᵢ)` parity, `crystal` routing & `previewCandidateGeometry` metadata, hydrate parsing (`CuSO4·5H2O` / `CaSO4·0.5H2O`), and share-URL round-trip defaults.
4. **Tier 4 — Ground-Truth Reference Suite**: Separates **Reference Benchmarks** (NIST WebBook / JANAF, CODATA 2018, Gillespie–Nyholm VSEPR, crystallography), **Model Estimates** (Miedema, Born–Haber / Kapustinskii, bond-enthalpy, Lux–Flood, van Arkel–Ketelaar), and **Known Model Gaps** (`KNOWN_GAP` / `xfail`, which fail only under `--strict-gaps`).
5. **Tier 5 — Exhaustive Fuzzing**: Sweeps all 118 elements across 3 `(T, P)` regimes (`354` runs) plus a deterministic seeded sweep of `480` mixtures (`300` binary, `100` ternary, `80` quaternary) checking Tiers 1–3 on every case.

Use `--json` for raw `chemiverse.verify.v1` JSON output, `--tier 1,2` to run selected tiers, and `--strict-gaps` to exit non-zero on `KNOWN_GAP` items.

---

## Design — Kinetic Monochrome OS

The interface is an implementation of **Kinetic Monochrome OS (KM-OS)**. The
adaptation is recorded in `design-os/DESIGN_SOUL.md`; the reusable engine lives
in `design-os/living-field.js`, `design-os/kinetic-primitives.js`, and
`design-os/tokens.css`.

- **Project soul:** an orbital wavefunction field. Nodal shells breathe out from
  a centre, angular lobes phase-shift against them, and the field becomes a
  crystal-plane lattice on demand. Gibbs solving swirls it inward; reaction
  completion bursts it outward; errors glitch it.
- **85 / 15 contrast:** almost all pixels are matte charcoal, warm newsprint,
  obsidian, or espresso monochrome. Warm ochre, terracotta, and sand are
  reserved for the atomic probe, staged elements, the primary compute action,
  live status, and the focal metric values.
- **Four moods:** `observatory` (default), `nocturne`, `almanac`, and
  `solstice`, switchable from the header rail through `<html data-mood>`.
  Moods persist in local storage.
- **Focal entity:** a handcrafted pixel atomic probe in the lower-right corner
  with `idle`, `thinking`, `surge`, and `error` postures.
- **Honest typography:** JetBrains Mono and tabular numerals throughout, with
  Silkscreen reserved for the instrument wordmark. Box-drawing corner ticks,
  dashed structural dividers, and character-native readouts (`asciiBar`,
  `brailleSparkline`, braille loading glyphs) carry the data.
- **Whole-environment statefulness:** searching, thermal scrubbing, solving,
  success, and failure move the field, the probe, and the HUD together. Tactile
  WebAudio foley is optional and off by default.
- **Accessibility:** focus-visible rings, dialog focus containment, labelled
  controls, an `aria-live` reaction status, and a full
  `prefers-reduced-motion` fallback that calms the field and stops stepped
  animation.

The periodic table scrolls horizontally inside its stage on narrow screens;
the rest of the layout stacks. Element colours from the tensor palette are
reused in the 3D viewport legend.

---

## Repository layout

```
index.html                  instrument markup
css/style.css               design system and engine UI
js/app.js                   UI state, rendering, worker calls
js/molecule3d.js            Three.js Bohr/molecule/crystal renderer
js/engine/reactor.js        public react() orchestration
js/engine/worker.js         module worker entry
js/engine/physics/          element derivation and quantum nuance
js/engine/bonding/          bond character, Hume-Rothery, noble-gas barrier
js/engine/thermodynamics/   candidates, Gibbs LP, exact balancing, energy model
js/engine/geometry/         VSEPR/Thomson and crystal lattices
js/engine/verify/           5-tier invariants, benchmarks, fuzzing & runner
js/engine/species.js        composition and species construction
js/engine/formula.js        formula parsing and composition arithmetic
data/elements.js            curated element records
data/elements_tensor.js     118-element immutable tensor
data/thermo.js              reference formation data
tests/engine.test.mjs       regression and conservation suite
tests/verify/               5-tier CLI verification gate (verify.mjs) & report
```

Legacy files `data/reactions.js` and `js/reaction-engine.js` are retained from
the initial release but are not imported by the current module app.
