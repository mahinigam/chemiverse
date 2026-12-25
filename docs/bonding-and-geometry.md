# Bonding & 3D Geometry Models

This document explains how Chemiverse classifies chemical bonding and constructs 3D molecular and crystal structures under `js/engine/bonding/` and `js/engine/geometry/`.

---

## 1. Bonding Continuum (`vanArkelKetelaar.js`)

Chemiverse computes ionic, covalent, and metallic character fractions using the **van Arkel–Ketelaar triangle** (based on Allen electronegativity differences `Δχ` and average electronegativity `χ_avg`), rather than hard binary labels.

- Example classifications at STP:
  - `NaCl`: ionic (`~0.71`)
  - `CH₄`: covalent (`~0.98`)
  - `H₂O`: polar covalent (`~0.35` ionic)

---

## 2. Alloys & Intermetallics (`humeRothery.js`)

- **Miedema-style mixing enthalpy (`miedemaMixingEnthalpy`):** Combines electronegativity/work-function mismatch, electron-density proxy (from `I₁` and radius), elastic atomic size-mismatch strain, d/f–p hybridization stabilization, and an immiscibility cutoff for extreme `Δr`.
- **Single source of truth:** `alloyReport().deltaHmix` matches `estimateAlloyThermo().deltaH / totalAtoms` exactly (verified in Tier 3).
- **Structure prediction (`predictAlloyStructure`):** Uses valence electron concentration (VEC) and size mismatch to assign `BCC`, `FCC`, `HCP`, or ordered `B2` (restricted to near-equiatomic binaries, `|x_A − 0.5| ≤ 0.05`).

---

## 3. Noble-Gas Kinetic Barriers (`nobleGasBarrier.js`)

Noble gases are not hardcoded as inert. Chemiverse estimates a kinetic barrier from ionization energy and partner electron affinity, plus an onset temperature:
- `Xe + F₂`: kinetically excluded at `298 K`, accessible as metastable linear `XeF₂` around `~540–700 K`.
- `Ar + F₂`: excluded at ordinary laboratory temperatures.

---

## 4. Molecular Geometry (`thomsonVsepr.js`)

- **Thomson-point domain solver:** Places steric domains on a unit sphere by minimizing mutual repulsion, applying lone-pair compression to reproduce standard VSEPR angles (e.g., `H₂O` bent `104.5°`, `NH₃` trigonal pyramidal `107°`, `CH₄` tetrahedral `109.5°`, `CO₂` linear `180°`).
- **BFS spanning-tree placement for oxyacids:** Polyatomic acids such as `H₂SO₄`, `H₃PO₄`, `HNO₃`, and `HClO₄` place every atom (`H`, `O`, and central heteroatom) with exact element-set and stoichiometric parity.

---

## 5. Crystal Lattices (`crystalLattice.js`)

`crystalFor(sp, tensors, supercell)` supports orthogonal, **monoclinic (`β`)**, and **trigonal/hexagonal (`γ`)** unit cells with nearest-neighbor bond generation and supercell scaling (`1×1×1` to `3×3×3`).

| Lattice Type | Prototype / Space Group | Key Details |
|---|---|---|
| `SC`, `BCC`, `FCC`, `HCP`, `DC` | Elemental metals & diamond | Native elemental lattices; `HCP` uses `cutoff = a × 1.15` |
| `B2` | Ordered CsCl-type alloy | Near-equiatomic binary intermetallics (e.g., `NiTi`) |
| `NaCl` / `rockSalt` | Rock-salt | `1:1` ionic/polar-network solids (e.g., `NaCl`, `TiN`) |
| `CsCl` | Caesium chloride | High radius-ratio `1:1` ionic solids |
| `fluorite` | `CaF₂`-type | `1:2` and `2:1` ionic solids |
| `zincblende` | `ZnS`-type | Tetrahedral covalent solids (e.g., `GaAs`) |
| `AX3`, `corundum`, `AX4` | Trihalides, sesquioxides, `AX₄` | Stoichiometric ionic prototypes |
| `ionic-polyatomic` | Polyatomic salts | Full ion placement for `Ca(OH)₂`, `CaCO₃`, `(NH₄)₂SO₄` |
| `perovskite` | `ABO₃` (`Pm-3m`) | Cubic perovskite basis (`BaTiO₃`, `CaTiO₃`, `SrTiO₃`) |
| `spinel` | `AB₂O₄` (`Fd-3m`) | 14-atom reduced basis (2 tet `A`, 4 oct `B`, 8 `O`) |
| `olivine` | `A₂BO₄` (`Pnma`) | 14-atom orthorhombic reduced basis (`Mg₂SiO₄`) |
| `ybco` | `YBa₂Cu₃O₇` (`Pmmm`) | Exact 13-atom triple-perovskite cell (`a = 3.85 Å`, `c = 11.68 Å`) |
| `tenorite` | `CuO` (`C2/c`) | Monoclinic `Z = 4` cell (`a = 4.684 Å`, `b = 3.423 Å`, `c = 5.129 Å`, `β = 99.54°`), square-planar `CuO₄` |
| `quartz` | `SiO₂` / `GeO₂` (`P3₁21`) | Trigonal `Z = 3` 3D tetrahedral network (`a = 4.913 Å`, `c = 5.405 Å`, `γ = 120°`) |
