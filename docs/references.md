# Scientific References & Standards

Every constant, thermochemical dataset, model equation, and reference benchmark used in Chemiverse and its 5-tier verification suite is grounded in the following published standards and literature (matching `LITERATURE_CITATIONS` in `js/engine/verify/benchmarks.js` and inline citations in `data/shomate.js` and `js/engine/thermodynamics/aqueous.js`).

---

## Fundamental Constants & Definitions

- **CODATA 2018 / 2019 SI Redefinition** — Molar gas constant `R = 8.314462618 J·mol⁻¹·K⁻¹` and Faraday constant `F = 96485.33212 C·mol⁻¹`.
- **IUPAC Compendium of Chemical Terminology / Green Book** — Standard state pressure `P° = 1 bar = 10⁵ Pa`.

## Thermochemical Data & Heat Capacities

- **NIST Chemistry WebBook, SRD 69** — Standard formation enthalpies `ΔH_f°`, standard molar entropies `S°`, and Shomate polynomial parameters. <https://webbook.nist.gov/chemistry/>
- **Chase, M. W. (1998), NIST-JANAF Thermochemical Tables, 4th ed.** — Reference `ΔH_f°`, `ΔG_f°`, entropy overrides (`Ca`, `Fe`), and piecewise Shomate `Cp°(T)` polynomials used in `data/shomate.js`. <https://janaf.nist.gov/>

## Bonding, Alloys & Lattice Energy Models

- **Allen, L. C., Capitani, J. F., Kolks, G. A., & Sproul, G. D. (1993)** — *J. Mol. Struct.* 300, 647–655. van Arkel–Ketelaar bonding triangle (`js/engine/bonding/vanArkelKetelaar.js`).
- **de Boer, F. R., Boom, R., Mattens, W. C. M., Miedema, A. R., & Niessen, A. K. (1988)** — *Cohesion in Metals: Transition Metal Alloys*, North-Holland. Basis for Chemiverse's Miedema-style mixing enthalpy (`js/engine/bonding/humeRothery.js`).
- **Kapustinskii, A. F. (1956)** — *Q. Rev. Chem. Soc.* 10(3), 283–294. Lattice energy approximation for Born–Haber cycles (`js/engine/thermodynamics/energyEstimator.js`).
- **Pauling electronegativity & standard mean bond-dissociation enthalpies** — Used for covalent bond-enthalpy fallback estimation.
- **Lux–Flood oxide acid–base stabilization** — Used alongside binary oxide sums for ternary oxide formation estimates.

## Molecular Geometry & Crystallography

- **Gillespie, R. J., & Nyholm, R. S. (1957)** — *Q. Rev. Chem. Soc.* 11, 339–380; **NIST CCCBDB** — VSEPR geometry and bond-angle benchmarks (`H₂O`, `NH₃`, `CH₄`, `CO₂`, `XeF₂`).
- **Shannon, R. D. (1976)** — *Acta Cryst.* A32, 751–767. Effective ionic radii guiding lattice constants and radius-ratio classification.
- **Experimental crystal prototypes** implemented in `js/engine/geometry/crystalLattice.js`:
  - `CuO` monoclinic `C2/c` tenorite (`a = 4.684 Å`, `b = 3.423 Å`, `c = 5.129 Å`, `β = 99.54°`, `Z = 4`)
  - `SiO₂` trigonal `P3₁21` α-quartz (`a = 4.913 Å`, `c = 5.405 Å`, `γ = 120°`, `Z = 3`)
  - `YBa₂Cu₃O₇` orthorhombic `Pmmm` (`a = 3.85 Å`, `c = 11.68 Å`, 13-atom unit cell)
  - `AB₂O₄` spinel (`Fd-3m`, 14-atom reduced basis) & `A₂BO₄` olivine (`Pnma`, 14-atom reduced basis)

## Aqueous Physical Chemistry

- **Davies equation** (extension of Debye–Hückel limiting law, `A = 0.509` at `298.15 K`) — Single-ion activity coefficients for ionic strength `I ≤ 0.5 M` (`js/engine/thermodynamics/aqueous.js`).
- **Marcus standard ionic hydration enthalpies (`ΔH_hyd°`) & NIST SRD 69 hydrate enthalpies** — Used for `CuSO₄·5H₂O`, `CaSO₄·2H₂O`, `CaSO₄·0.5H₂O`, `Na₂CO₃·10H₂O`, and `MgSO₄·7H₂O`.
- **Standard aqueous `pK_a` tables (298.15 K)** — Exact polyprotic α-fraction speciation for `H₂CO₃`, `H₂SO₄`, `H₃PO₄`, `CH₃COOH`, and `NH₄⁺`.
