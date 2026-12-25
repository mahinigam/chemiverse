# 5-Tier Scientific Verification System

Chemiverse enforces universal physical laws, differential sensitivities, cross-subsystem parity, literature benchmarks, and exhaustive fuzzing via a pure ES-module verification engine under `js/engine/verify/` (zero Node-only imports — runs identically in Node CLI and the browser UI).

---

## Running the Gate

```bash
npm test                                     # 42-check regression & conservation suite
npm run verify                               # All 5 tiers + writes tests/verify/last-report.json
npm run verify -- --json --no-write          # Machine-readable CI JSON output
npm run verify -- --tier 1,2,3 --no-write    # Fast law & parity subset
npm run verify -- --strict-gaps              # Exit non-zero if any KNOWN_GAP exists
```

- **Schema:** `chemiverse.verify.v1`
- **Exit code:** Non-zero if any Tier 1–3, Tier 4 `reference`/`estimated`, or Tier 5 check fails (or on `gap` when `--strict-gaps` is enabled).

---

## The 5 Tiers

| Tier | Name | What It Checks | Failure Policy |
|---|---|---|---|
| **1** | **Hard Physical Laws** | 3-way atom conservation (`staged ≡ LHS ≡ RHS ≡ products + leftover`); `geometry.atoms` element-set, stoichiometry & 3D overlap checks; formal charge neutrality (`Σ qᵢ nᵢ = 0`, 86 candidates); Second Law optimality (`ΔG_rxn ≤ 0` unless `metastable`); domain validation throws (`T ≤ 0`, `P ≤ 0`, `moles ≤ 0`, `NaN`). | **Hard fail (zero tolerance)** |
| **2** | **Differential, Symmetry & Phase Laws** | Le Chatelier pressure shift (`Δν_gas · R · T · ln(P₂/P₁)`); Gibbs–Helmholtz slope (`ΔG(T₂) − ΔG(T₁) ≈ −ΔS_avg · ΔT / 1000`); permutation invariance (`[A,B] ≡ [B,A]`); extensive/intensive scaling invariance (`2×` moles); 118-element `phaseAt(T)` continuity across `T_m`/`T_b`. | **Hard fail** |
| **3** | **Cross-Subsystem Parity** | `alloyReport().deltaHmix === estimateAlloyThermo().deltaH / nAtoms`; Ellingham basis (`kJ/mol O₂` or `kJ/mol atom`) & `ΔG(Tᵢ)` parity; `crystal` routing & runner-up metadata (`ions`, `polyatomic`, `oxideSites`); hydrate/adduct parsing (`CuSO₄·5H₂O`, `CuSO₄.5H₂O`, `CaSO₄.0.5H₂O`, rejecting `CuSO₄ 5H₂O`); URL hash round-trips & defaults (`298 K`, `2×2×2`). | **Hard fail** |
| **4** | **Ground-Truth Reference Suite** | Provenance-separated benchmarks: **38 `Reference Benchmarks`** (CODATA 2018, NIST WebBook / JANAF, Gillespie–Nyholm VSEPR, Shannon/experimental lattices including `CuO` tenorite, `SiO₂` α-quartz & Shomate `ΔCp(T)`) and **6 `Model Estimates`** (Miedema, Born–Haber/Kapustinskii, bond enthalpy, Lux–Flood, van Arkel–Ketelaar, aqueous Davies/Marcus/α-speciation). | Hard fail on `reference` / `estimated` regressions; explicit `KNOWN_GAP` bucket stays empty (`gap=0`) |
| **5** | **Exhaustive Fuzzing** | Deterministic (`FUZZ_SEED = 0x5EED2026`) sweep of **354 single-element runs** (`118 × 3` `(T, P)` regimes) and **480 seeded mixtures** (`300` binary, `100` ternary, `80` quaternary across 3 `(T, P)` regimes), checking Tiers 1–3 on every case. | **Hard fail** |

---

## Latest Verified Scorecard

```text
GATE RESULT: PASS · pass=65 warn=0 gap=0 fail=0 hardFail=0 (strict-gaps=ON)
Elapsed: ~1.9 s · npm test: 42/42 passed
```

The latest full JSON report is persisted at [last-report.json](../tests/verify/last-report.json).

---

## Live In-App Audit Badge

Every reaction computed in the UI also runs `auditReactionResult()` from `js/engine/verify/invariants.js`, surfacing a compact live `#reaction-audit-badge` inside the Result Dashboard (verifying atom conservation, charge neutrality, Second Law status, and data provenance for the displayed result).
