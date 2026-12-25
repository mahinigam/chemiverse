// data/shomate.js
// ============================================================================
// NIST Chemistry WebBook (SRD 69) / NIST-JANAF Shomate Equation Parameters
//
// Standard Shomate formulation with t = T / 1000 (T in K):
//   Cp°(t)          = A + B·t + C·t² + D·t³ + E/t²           [J/(mol·K)]
//   H°(t) − H°298   = A·t + B·t²/2 + C·t³/3 + D·t⁴/4 − E/t + F − H  [kJ/mol]
//   S°(t)           = A·ln(t) + B·t + C·t²/2 + D·t³/3 − E/(2·t²) + G [J/(mol·K)]
//
// Reference: Chase, M. W. (1998), NIST-JANAF Thermochemical Tables, 4th ed.
//            https://webbook.nist.gov/chemistry/
// ============================================================================

export const SHOMATE_DATA = {
  // ---- Reference gases ----
  'O2(g)': [
    { tMin: 100, tMax: 700, A: 31.32234, B: -20.23531, C: 57.86644, D: -36.50624, E: -0.007374, F: -8.903471, G: 246.7945, H: 0 },
    { tMin: 700, tMax: 2000, A: 30.03235, B: 8.772972, C: -3.988133, D: 0.788313, E: -0.741599, F: -11.32468, G: 236.1663, H: 0 },
    { tMin: 2000, tMax: 6000, A: 20.91111, B: 10.72071, C: -2.020498, D: 0.146449, E: 9.245722, F: 5.337651, G: 237.6185, H: 0 },
  ],
  'N2(g)': [
    { tMin: 100, tMax: 500, A: 28.98641, B: 1.853978, C: -9.647459, D: 16.63537, E: 0.000117, F: -8.671914, G: 226.4168, H: 0 },
    { tMin: 500, tMax: 2000, A: 19.50583, B: 19.88705, C: -8.598535, D: 1.369784, E: 0.527601, F: -4.935202, G: 212.3900, H: 0 },
    { tMin: 2000, tMax: 6000, A: 35.51872, B: 1.128728, C: -0.196103, D: 0.014662, E: -4.553760, F: -18.97091, G: 224.9810, H: 0 },
  ],
  'H2(g)': [
    { tMin: 298, tMax: 1000, A: 33.066178, B: -11.363417, C: 11.432816, D: -2.772874, E: -0.158558, F: -9.980797, G: 172.707974, H: 0 },
    { tMin: 1000, tMax: 2500, A: 18.563083, B: 12.257357, C: -2.859786, D: 0.268238, E: 1.977990, F: -1.147438, G: 156.288133, H: 0 },
    { tMin: 2500, tMax: 6000, A: 43.413560, B: -4.293079, C: 1.272428, D: -0.096876, E: -20.533862, F: -38.515158, G: 162.081354, H: 0 },
  ],
  // ---- Key combustion, synthesis & metallurgical molecules ----
  'CO(g)': [
    { tMin: 298, tMax: 1300, A: 25.56759, B: 6.096130, C: 4.054656, D: -2.671301, E: 0.131021, F: -118.0089, G: 227.3665, H: -110.5271 },
    { tMin: 1300, tMax: 6000, A: 35.15070, B: 1.300095, C: -0.205921, D: 0.013550, E: -3.282780, F: -127.8375, G: 231.7120, H: -110.5271 },
  ],
  'CO2(g)': [
    { tMin: 298, tMax: 1200, A: 24.99735, B: 55.18696, C: -33.69137, D: 7.948387, E: -0.136638, F: -403.6075, G: 228.2431, H: -393.5224 },
    { tMin: 1200, tMax: 6000, A: 58.16639, B: 2.720074, C: -0.492289, D: 0.038844, E: -6.447293, F: -425.9186, G: 263.6125, H: -393.5224 },
  ],
  'H2O(g)': [
    { tMin: 500, tMax: 1700, A: 30.09200, B: 6.832514, C: 6.793435, D: -2.534480, E: 0.082139, F: -250.8810, G: 223.3967, H: -241.8264 },
    { tMin: 1700, tMax: 6000, A: 41.96426, B: 8.622053, C: -1.499780, D: 0.098119, E: -11.15764, F: -272.1797, G: 219.7809, H: -241.8264 },
  ],
  'NH3(g)': [
    { tMin: 298, tMax: 1400, A: 19.99563, B: 49.77119, C: -15.37599, D: 1.921168, E: 0.189174, F: -53.30667, G: 203.8591, H: -45.89806 },
    { tMin: 1400, tMax: 6000, A: 52.02427, B: 18.48801, C: -3.765128, D: 0.248541, E: -12.45799, F: -85.53895, G: 223.8022, H: -45.89806 },
  ],
  'CH4(g)': [
    { tMin: 298, tMax: 1300, A: -0.703029, B: 108.4773, C: -42.52157, D: 5.862788, E: 0.678565, F: -76.84376, G: 158.7163, H: -74.87310 },
    { tMin: 1300, tMax: 6000, A: 85.81217, B: 11.26467, C: -2.114146, D: 0.138190, E: -26.42221, F: -153.5327, G: 224.4143, H: -74.87310 },
  ],
  'SO2(g)': [
    { tMin: 298, tMax: 1200, A: 21.43049, B: 74.35094, C: -57.75217, D: 16.35534, E: 0.086731, F: -305.7688, G: 254.8872, H: -296.8422 },
    { tMin: 1200, tMax: 6000, A: 57.48188, B: 1.009328, C: -0.076290, D: 0.005174, E: -4.045401, F: -324.4140, G: 302.7798, H: -296.8422 },
  ],
  // ---- Key condensed oxides & elements ----
  'FeO(s)': [
    { tMin: 298, tMax: 1650, A: 45.75120, B: 18.78553, C: -5.952201, D: 0.852779, E: -0.081265, F: -286.7420, G: 110.3120, H: -272.0441 },
  ],
  'Fe2O3(s)': [
    { tMin: 298, tMax: 950, A: 93.43834, B: 108.3577, C: -50.86447, D: 25.58683, E: -1.611330, F: -863.2094, G: 161.0719, H: -825.5032 },
    { tMin: 950, tMax: 2500, A: 110.9362, B: 32.04714, C: -9.192333, D: 0.901506, E: 5.433677, F: -843.1471, G: 228.3548, H: -825.5032 },
  ],
  'Fe(s)': [
    { tMin: 298, tMax: 1809, A: 18.42868, B: 24.64301, C: -8.913720, D: 9.664706, E: -0.012643, F: -6.573022, G: 42.51488, H: 0 },
  ],
  'C(s)': [
    // Graphite Cp°(T) compact polynomial fit (NIST-JANAF)
    { tMin: 298, tMax: 3000, A: 17.166, B: 4.271, C: 0, D: 0, E: -0.879, F: -8.72, G: 25.41, H: 0 },
  ],
  'MgO(s)': [
    { tMin: 298, tMax: 3105, A: 47.25995, B: 5.681621, C: -0.872665, D: 0.104300, E: -1.053955, F: -619.1316, G: 76.46176, H: -601.2408 },
  ],
  'CaO(s)': [
    { tMin: 298, tMax: 3200, A: 49.95403, B: 4.887916, C: -0.352056, D: 0.046187, E: -0.825097, F: -652.9718, G: 92.56096, H: -635.0894 },
  ],
  'Al2O3(s)': [
    { tMin: 298, tMax: 2327, A: 102.4290, B: 38.74980, C: -15.91090, D: 2.628181, E: -3.007551, F: -1717.930, G: 146.8160, H: -1675.690 },
  ],
  'SiO2(s)': [
    { tMin: 298, tMax: 847, A: -6.076591, B: 251.6755, C: -324.7964, D: 168.5604, E: 0.002548, F: -917.6893, G: -27.96962, H: -910.8568 },
    { tMin: 847, tMax: 1996, A: 58.75340, B: 10.27925, C: -0.131384, D: 0.025210, E: 0.025601, F: -929.3292, G: 105.8092, H: -910.8568 },
  ],
  'TiO2(s)': [
    { tMin: 298, tMax: 2130, A: 67.29830, B: 18.70940, C: -11.57900, D: 2.449561, E: -1.485471, F: -968.2500, G: 121.3000, H: -944.7472 },
  ],
};

function selectSegment(key, T) {
  const segs = SHOMATE_DATA[key];
  if (!segs?.length) return null;
  for (const s of segs) {
    if (T >= s.tMin && T <= s.tMax) return s;
  }
  return T < segs[0].tMin ? segs[0] : segs[segs.length - 1];
}

function evalSeg(s, T) {
  const t = Math.max(0.05, T / 1000);
  const cp = s.A + s.B * t + s.C * t * t + s.D * t ** 3 + s.E / (t * t);
  const dH = s.A * t + (s.B * t ** 2) / 2 + (s.C * t ** 3) / 3 + (s.D * t ** 4) / 4 - s.E / t + s.F - s.H;
  const S = s.A * Math.log(t) + s.B * t + (s.C * t ** 2) / 2 + (s.D * t ** 3) / 3 - s.E / (2 * t * t) + s.G;
  return { cp, dH, S };
}

function phaseKeyFor(formula, phase) {
  const sfx = phase === 'solid' ? 's' : phase === 'liquid' ? 'l' : phase === 'gas' ? 'g' : 'aq';
  return `${formula}(${sfx})`;
}

/** True when NIST-JANAF Shomate parameters exist for (formula, phase). */
export function hasShomate(formula, phase) {
  return Boolean(SHOMATE_DATA[phaseKeyFor(formula, phase)]);
}

/**
 * Evaluate sensible enthalpy change H°(T) − H°(298.15) [kJ/mol] and
 * entropy change S°(T) − S°(298.15) [J/(mol·K)], anchored to 0 at 298.15 K
 * so Kirchhoff integration is continuous and exact at the reference state.
 */
export function shomateDelta(formula, phase, T) {
  const key = phaseKeyFor(formula, phase);
  if (!SHOMATE_DATA[key]) return null;
  const seg = selectSegment(key, T);
  const segRef = selectSegment(key, 298.15);
  const atT = evalSeg(seg, T);
  const atRef = evalSeg(segRef, 298.15);
  return {
    cp: atT.cp,
    dH: atT.dH - atRef.dH,
    dS: atT.S - atRef.S,
    source: 'NIST-JANAF Shomate',
  };
}
