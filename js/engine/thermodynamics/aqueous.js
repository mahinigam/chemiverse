// engine/thermodynamics/aqueous.js
// ============================================================================
// Aqueous Hydration, Activity & Speciation Model.
//
// Implements standard textbook physical chemistry for aqueous species &
// hydrated salts without breaking the dry Gibbs reactor:
//   - Davies extension of Debye–Hückel activity coefficients (I ≤ 0.5 M)
//   - Standard ionic hydration enthalpies ΔH_hyd° (Marcus 1991 / NIST SRD 69)
//   - Exact diprotic / monoprotic acid–base α-fraction speciation
//   - Hydrate formation / hydration enthalpy ΔH_hyd(salt·nH2O)
// ============================================================================

/** Standard ionic hydration enthalpies ΔH_hyd° at 298.15 K (kJ/mol). */
export const ION_HYDRATION_KJ = {
  'H+': -1091,
  'Li+': -520,
  'Na+': -406,
  'K+': -322,
  'NH4+': -307,
  'Mg2+': -1921,
  'Ca2+': -1577,
  'Cu2+': -2100,
  'Zn2+': -2046,
  'Fe2+': -1946,
  'Fe3+': -4430,
  'Al3+': -4665,
  'OH-': -460,
  'F-': -515,
  'Cl-': -381,
  'Br-': -347,
  'I-': -305,
  'NO3-': -314,
  'HCO3-': -380,
  'CO32-': -1314,
  'SO42-': -1059,
};

/** Published hydrate enthalpy of hydration ΔH_hyd° (salt(s) + n H2O(l) → salt·nH2O(s), kJ/mol). */
export const HYDRATE_THERMO = {
  'CuSO4·5H2O': { dH_f: -2279.7, dH_hyd: -78.2, waterCount: 5, anhydrous: 'CuSO4', source: 'NIST Chemistry WebBook SRD 69' },
  'CaSO4·2H2O': { dH_f: -2022.6, dH_hyd: -17.2, waterCount: 2, anhydrous: 'CaSO4', source: 'NIST Chemistry WebBook SRD 69' },
  'CaSO4·0.5H2O': { dH_f: -1576.7, dH_hyd: -19.3, waterCount: 0.5, anhydrous: 'CaSO4', source: 'NIST Chemistry WebBook SRD 69' },
  'Na2CO3·10H2O': { dH_f: -4081.3, dH_hyd: -91.2, waterCount: 10, anhydrous: 'Na2CO3', source: 'NIST Chemistry WebBook SRD 69' },
  'MgSO4·7H2O': { dH_f: -3388.7, dH_hyd: -102.0, waterCount: 7, anhydrous: 'MgSO4', source: 'NIST Chemistry WebBook SRD 69' },
};

/** Standard aqueous acid dissociation constants (298.15 K). */
export const AQUEOUS_PKA = {
  H2CO3: { pKa: [6.35, 10.33], species: ['H2CO3(aq)', 'HCO3-(aq)', 'CO32-(aq)'] },
  H2SO4: { pKa: [-3.0, 1.99], species: ['H2SO4(aq)', 'HSO4-(aq)', 'SO42-(aq)'] },
  H3PO4: { pKa: [2.15, 7.20, 12.35], species: ['H3PO4(aq)', 'H2PO4-(aq)', 'HPO42-(aq)', 'PO43-(aq)'] },
  CH3COOH: { pKa: [4.76], species: ['CH3COOH(aq)', 'CH3COO-(aq)'] },
  NH4: { pKa: [9.25], species: ['NH4+(aq)', 'NH3(aq)'] },
};

/**
 * Davies equation for mean/single-ion activity coefficient γᵢ in water at 298.15 K:
 *   log₁₀(γᵢ) = −A · zᵢ² · (√I / (1 + √I) − 0.3 · I)
 * where A = 0.509 (mol/kg)^(−1/2) at 298.15 K.
 */
export function daviesActivityCoeff(charge, ionicStrength = 0.01, T = 298.15) {
  const z = Number(charge) || 0;
  const I = Math.max(0, Math.min(0.5, Number(ionicStrength) || 0));
  if (z === 0 || I === 0) return 1.0;
  // Weak temperature dependence of Debye–Hückel A parameter around 298.15 K.
  const A = 0.509 * Math.pow(298.15 / Math.max(273.15, T), 0.15);
  const sqrtI = Math.sqrt(I);
  const logGamma = -A * z * z * (sqrtI / (1 + sqrtI) - 0.3 * I);
  return Math.pow(10, logGamma);
}

/**
 * Exact α-fraction speciation for a polyprotic acid HₙA at given pH.
 * Returns { [speciesName]: fraction } summing to 1.000.
 */
export function polyproticSpeciation(acidKey, pH = 7.0) {
  const def = AQUEOUS_PKA[acidKey];
  if (!def) return null;
  const h = Math.pow(10, -Math.max(-2, Math.min(16, Number(pH) || 7)));
  const kas = def.pKa.map((p) => Math.pow(10, -p));
  const n = kas.length;
  // Terms: [H+]^n, [H+]^(n-1)·K1, [H+]^(n-2)·K1·K2, ...
  const weights = [];
  let kProd = 1;
  for (let i = 0; i <= n; i++) {
    if (i > 0) kProd *= kas[i - 1];
    weights.push(Math.pow(h, n - i) * kProd);
  }
  const denom = weights.reduce((a, b) => a + b, 0);
  const fractions = {};
  def.species.forEach((sp, i) => {
    fractions[sp] = weights[i] / denom;
  });
  return { acid: acidKey, pH, pKa: [...def.pKa], fractions };
}

/** Convenience helper for the carbonate buffer system (H2CO3 / HCO3− / CO3²−). */
export function carbonateSpeciation(pH = 7.0) {
  return polyproticSpeciation('H2CO3', pH);
}

/**
 * Compute aqueous hydration & activity summary for a formula / hydrate.
 * @param {{ formula: string, pH?: number, ionicStrength?: number, T?: number }} opts
 */
export function analyzeAqueous({ formula, pH = 7.0, ionicStrength = 0.01, T = 298.15 } = {}) {
  const key = String(formula || '').replace(/\(aq\)$/i, '').replace(/\(s\)$/i, '');
  const hydrate = HYDRATE_THERMO[key] || null;
  const acidKey = Object.keys(AQUEOUS_PKA).find((k) => key === k);
  const speciation = acidKey ? polyproticSpeciation(acidKey, pH) : null;

  const gamma1 = daviesActivityCoeff(1, ionicStrength, T);
  const gamma2 = daviesActivityCoeff(2, ionicStrength, T);

  return {
    model: 'Davies activity + Marcus hydration + exact polyprotic α-speciation',
    formula: key,
    T,
    pH,
    ionicStrength,
    activityCoefficients: { monovalent: gamma1, divalent: gamma2 },
    hydrate,
    speciation,
    ionHydrationEnthalpy: key === 'CuSO4' || key === 'CuSO4·5H2O'
      ? ION_HYDRATION_KJ['Cu2+'] + ION_HYDRATION_KJ['SO42-']
      : key === 'H2CO3'
        ? ION_HYDRATION_KJ['H+'] + ION_HYDRATION_KJ['HCO3-']
        : null,
  };
}
