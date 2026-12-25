# Thermodynamics & Solvers

This document explains the exact thermodynamic equations, solvers, and data precedence used by Chemiverse under `js/engine/thermodynamics/` and `data/`.

---

## 1. Data Precedence & Provenance

For every candidate species at `(T, P)`:

1. **Elemental standard state** — Zero enthalpy, entropy, and Gibbs energy of formation at every temperature (`ΔH_f = 0`, `ΔS_f = 0`, `ΔG_f = 0`).
2. **Reference formation data (`data/thermo.js`)** — Standard `ΔH_f°(298.15 K)` and `S°(298.15 K)` at `1 bar` take precedence whenever a formula/phase key exists (`estimated: false`).
   - When NIST-JANAF Shomate parameters exist in `data/shomate.js` for both the product and its reference elements, Kirchhoff integration updates `ΔH_f(T)` and `ΔS_f(T)` continuously (`cpModel: 'shomate'`).
3. **First-principles models (`estimated: true`)** —
   - **Alloys / Intermetallics:** Miedema-style mixing enthalpy (`miedemaMixingEnthalpy`) + ideal configurational entropy (`−R Σ xᵢ ln xᵢ`).
   - **Ternary Oxides:** Sum of constituent binary oxides + Lux–Flood acid–base stabilization term.
   - **Ionic Solids:** Born–Haber cycle with ionization energies, electron affinities, and Kapustinskii lattice enthalpy.
   - **Covalent Molecules:** Bond-enthalpy summation using tabulated bond dissociation energies with Pauling fallback.

Every estimated species is explicitly flagged `estimated: true` in the engine output and UI.

---

## 2. NIST-JANAF Shomate `ΔCp(T)` Integration (`data/shomate.js`)

With reduced temperature `t = T / 1000` (`T` in K):

```text
Cp°(t)        = A + B·t + C·t² + D·t³ + E/t²                          [J/(mol·K)]
H°(t) − H°298 = A·t + B·t²/2 + C·t³/3 + D·t⁴/4 − E/t + F − H          [kJ/mol]
S°(t)         = A·ln(t) + B·t + C·t²/2 + D·t³/3 − E/(2·t²) + G        [J/(mol·K)]
```

Sensible changes are anchored at `298.15 K` so `ΔH_f(298.15 K)` and `ΔS_f(298.15 K)` match `data/thermo.js` exactly and `∂ΔG/∂T = −ΔS(T)` holds smoothly across each polynomial segment.

Included species: `O2(g)`, `N2(g)`, `H2(g)`, `CO(g)`, `CO2(g)`, `H2O(g)`, `NH3(g)`, `CH4(g)`, `SO2(g)`, `Fe(s)`, `FeO(s)`, `Fe2O3(s)`, `C(s)`, `MgO(s)`, `CaO(s)`, `Al2O3(s)`, `SiO2(s)`, and `TiO2(s)`.

---

## 3. Ideal-Gas Pressure Sensitivity (Le Chatelier)

`estimateSpeciesThermo(sp, T, P)` applies the ideal-gas chemical potential shift relative to `P° = 1 bar`:

```text
Δν_gas = ν_gas(product) − Σ ν_gas(elemental reference states)
ΔG(T, P) = ΔG°(T) + Δν_gas · R · T · ln(P / 1 bar)
ΔS(T, P) = ΔS°(T) − Δν_gas · R · ln(P / 1 bar)
```

where `R = 8.314462618 J/(mol·K)` (CODATA 2018 / 2019 SI).

Example — Haber–Bosch (`N₂ + 3H₂ → 2NH₃`, `Δν_gas = −2`) at `700 K` with full Shomate `ΔCp(T)`:
- `1 bar`: unfavored (`ΔG_f(NH₃) = +27.19 kJ/mol`, inert)
- `100 bar`: barely positive (`+0.38 kJ/mol`, inert)
- `150–200 bar`: spontaneous (`ΔG = −3.95` to `−7.30 kJ/mol`)

---

## 4. Constrained Gibbs Minimizer & Exact Balancing

- **Solver:** `js/engine/thermodynamics/gibbsMinimizer.js` runs a dense simplex linear program minimizing `Σ nᵢ · ΔG_f,i(T, P)` subject to exact elemental conservation `A·n = b, n ≥ 0`.
- **Elemental channels:** Unreacted elemental species are always included in the LP, ensuring active reactions satisfy `ΔG_rxn ≤ 0` (Second Law optimality) unless explicitly flagged as a metastable kinetic product (e.g., `XeF₂` above its onset temperature).
- **Exact rational balancing:** Product and leftover mole amounts are converted to exact rationals (`js/engine/rational.js`), scaled by the LCM of denominators, and reduced by GCD to produce smallest whole-number coefficients (e.g., `8H₂ + S₈ + 16O₂ → 8H₂SO₄`).

---

## 5. Normalized Ellingham `ΔG(T)` Sweeps (`ellingham.js`)

`sweepEllingham(input, { tMin = 298, tMax = 3000, steps = 28 })` computes competing product curves across temperature on a **scientifically comparable basis**:
- **Oxide systems:** Normalized per mole of `O₂` (`2 · ΔG_f / n_O`, labeled `ΔG (kJ/mol O₂)`).
- **Non-oxide systems:** Normalized per mole of atoms (`ΔG_f / n_atoms`, labeled `ΔG (kJ/mol atom)`).

Curve crossovers and `ΔG = 0` crossings are detected by linear interpolation between adjacent temperature samples and plotted in `js/ui/ellinghamChart.js` with collision-avoiding leader labels.

---

## 6. Aqueous Hydration, Activity & Speciation (`aqueous.js`)

When a reaction involves aqueous or hydrated species (e.g., `H2CO3`, `H2SO4`, `H3PO4`, `CuSO4`), `reactor.js` attaches `result.aqueous` computed via:
- **Davies activity coefficient** (298.15 K, `A = 0.509`):
  `log₁₀(γᵢ) = −A · zᵢ² · (√I / (1 + √I) − 0.3 · I)`
- **Standard ionic hydration enthalpies (`ΔH_hyd°`)** for common cations/anions (`Cu²⁺`, `SO₄²⁻`, `H⁺`, `OH⁻`, `Na⁺`, `K⁺`, `Ca²⁺`, `Mg²⁺`, `Cl⁻`, `CO₃²⁻`, `HCO₃⁻`, `NO₃⁻`, `NH₄⁺`).
- **Hydrate formation / hydration enthalpies** for `CuSO₄·5H₂O`, `CaSO₄·2H₂O`, `CaSO₄·0.5H₂O`, `Na₂CO₃·10H₂O`, and `MgSO₄·7H₂O`.
- **Exact polyprotic α-fraction speciation** for `H₂CO₃` (`pKa = 6.35, 10.33`), `H₂SO₄`, `H₃PO₄`, `CH₃COOH`, and `NH₄⁺`.
