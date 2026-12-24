// js/ui/stories.js
// ============================================================================
// Curated interactive explainer stories for Chemiverse's Reaction Chamber.
// Each `mix` uses standard-state elemental species moles matching
// js/ui/mixParser.js and js/engine/species.js (e.g. H:2,O:1 = 2 H2 + 1 O2).
// ============================================================================

export const EXPLAINER_STORIES = Object.freeze([
  {
    id: 'noble-gas',
    tag: 'KINETICS vs THERMO',
    title: 'Noble Gas Reactivity',
    summary: 'At 298 K xenon and fluorine are kinetically excluded from reacting; raise T toward 700 K and XeF₂ unlocks as a metastable hypervalent product.',
    takeaway: 'Thermodynamic favorability alone is not enough — activation barriers gate noble-gas synthesis until thermal energy opens the channel.',
    mix: 'Xe:1,F:1',
    T: 298,
    logP: 0,
    compareMix: 'Xe:1,F:2',
  },
  {
    id: 'haber-bosch',
    tag: 'T vs P TRADEOFF',
    title: 'The Haber–Bosch Tradeoff',
    summary: 'N₂ + 3H₂ → 2NH₃ is exothermic and cuts gas moles in half. Low T favors yield, while high T speeds the N≡N cleavage — so industry forces P up to 100+ bar.',
    takeaway: 'Scrub P upward at 700 K to watch Le Chatelier pressure compression rescue an exothermic gas-phase equilibrium.',
    mix: 'N:0.5,H:1.5',
    T: 700,
    logP: 2,
    compareMix: 'N:1,H:3',
  },
  {
    id: 'ionic-vs-covalent',
    tag: 'BONDING REGIMES',
    title: 'Ionic Lattice vs. Covalent Gas',
    summary: 'Large Δχ turns Na + Cl₂ into a high-melting rock-salt crystal, whereas small Δχ drives C + O₂ into a discrete linear covalent gas.',
    takeaway: 'Bond character on the van Arkel–Ketelaar triangle dictates phase, crystal symmetry, and lattice energy.',
    mix: 'Na:2,Cl:1',
    T: 298,
    logP: 0,
    compareMix: 'C:1,O:1',
  },
  {
    id: 'alloys-intermetallics',
    tag: 'METALLURGY',
    title: 'Alloys & Intermetallics',
    summary: 'NiTi forms a strongly stabilized ordered intermetallic (shape-memory alloy), while five near-equal transition metals mix into a high-entropy Cantor phase.',
    takeaway: 'Mixing enthalpy (size, electronegativity, electron density) competes with configurational entropy across multi-metal compositions.',
    mix: 'Ni:1,Ti:1',
    T: 298,
    logP: 0,
    compareMix: 'Cr:1,Mn:1,Fe:1,Co:1,Ni:1',
  },
  {
    id: 'ternary-oxides',
    tag: 'CERAMICS',
    title: 'Ternary Oxides & Ceramics',
    summary: 'Charge-balanced ternaries like BaTiO₃ perovskites and CaCO₃ carbonates lock cations into rigid oxygen frameworks with high thermal stability.',
    takeaway: 'Inspect the Ellingham curve to see how temperature reshapes oxide stability and carbonate decomposition thresholds.',
    mix: 'Ba:1,Ti:1,O:1.5',
    T: 1200,
    logP: 0,
    compareMix: 'Ca:1,C:1,O:1.5',
  },
]);
