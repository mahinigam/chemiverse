// engine/geometry/crystalLattice.js
// ============================================================================
// Subsystem D2 — crystal lattice generators.
//
// Builds fractional-coordinate bases for the common inorganic structure types,
// derives the lattice constant from ionic/metallic radii, and emits a
// supercell with nearest-neighbour bonds for the 3D viewport.
// ============================================================================

import { ELEMENTS_TENSOR } from '../../../data/elements_tensor.js';
import { ionicRadius, isMetal } from '../physics/electronicConfig.js';
import { predictAlloyStructure } from '../bonding/humeRothery.js';
import { POLYATOMIC_RADII } from '../species.js';

const BASES = {
  SC: [[0, 0, 0]],
  BCC: [[0, 0, 0], [0.5, 0.5, 0.5]],
  FCC: [[0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0]],
  HCP: [[0, 0, 0], [2 / 3, 1 / 3, 0.5]],
  DC: [
    [0, 0, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0],
    [0.25, 0.25, 0.25], [0.25, 0.75, 0.75], [0.75, 0.25, 0.75], [0.75, 0.75, 0.25],
  ],
};

const PACKING = {
  SC: 0.52, BCC: 0.68, B2: 0.68, FCC: 0.74, HCP: 0.74, DC: 0.34, zincblende: 0.34,
  rockSalt: 0.67, NaCl: 0.67, CsCl: 0.73, fluorite: 0.62, perovskite: 0.72,
  spinel: 0.64, olivine: 0.60, ybco: 0.58, tenorite: 0.54, quartz: 0.48,
  AX3: 0.64, corundum: 0.66, AX4: 0.58, 'ionic-stoich': 0.56, 'ionic-polyatomic': 0.58,
};
const COORD = {
  SC: 6, BCC: 8, B2: 8, FCC: 12, HCP: 12, DC: 4, zincblende: 4,
  rockSalt: 6, NaCl: 6, CsCl: 8, fluorite: 8, perovskite: 6,
  spinel: 6, olivine: 6, ybco: 5, tenorite: 4, quartz: 4,
  AX3: 6, corundum: 6, AX4: 4, 'ionic-stoich': 6, 'ionic-polyatomic': 6,
};

function gcdInt(a, b) {
  let x = Math.abs(Math.round(a)), y = Math.abs(Math.round(b));
  while (y) { const t = x % y; x = y; y = t; }
  return x || 1;
}

function buildStoichCycle(atomCounts) {
  const entries = Object.entries(atomCounts || {})
    .map(([z, count]) => [Number(z), count])
    .filter(([, count]) => count > 0)
    .sort((a, b) => a[0] - b[0]);
  if (!entries.length) return [];
  // Scale fractional counts up to integers if needed.
  let scale = 1;
  for (const [, c] of entries) {
    if (Math.abs(c - Math.round(c)) > 1e-6) { scale = 100; break; }
  }
  const ints = entries.map(([z, c]) => [z, Math.max(1, Math.round(c * scale))]);
  const g = ints.reduce((acc, [, c]) => gcdInt(acc, c), ints[0][1]);
  const cycle = [];
  for (const [z, c] of ints) {
    const rep = c / g;
    for (let k = 0; k < rep; k++) cycle.push(z);
  }
  return cycle;
}

export function crystalFor(sp, tensors, supercell = 2) {
  const type = pickStructure(sp, tensors);
  if (!type) return null;
  const built = buildBasis(type, sp, tensors);
  if (!built) return null;
  const { basis, a, b, c, betaDeg = 90, gammaDeg = 90, cutoff } = built;
  const bLen = b || a;
  const cLen = c || a;
  const cosB = Math.abs(betaDeg - 90) < 1e-6 ? 0 : Math.cos((betaDeg * Math.PI) / 180);
  const sinB = Math.abs(betaDeg - 90) < 1e-6 ? 1 : Math.sin((betaDeg * Math.PI) / 180);
  const cosG = Math.abs(gammaDeg - 90) < 1e-6 ? 0 : Math.cos((gammaDeg * Math.PI) / 180);
  const sinG = Math.abs(gammaDeg - 90) < 1e-6 ? 1 : Math.sin((gammaDeg * Math.PI) / 180);
  const fracToCart = (fx, fy, fz) => ({
    x: fx * a + fy * bLen * cosG + fz * cLen * cosB,
    y: fy * bLen * sinG,
    z: fz * cLen * sinB,
  });

  const atoms = [];
  const n = Math.max(1, Math.min(3, supercell));
  let nx = n, ny = n, nz = n;
  const cycle = (sp.kind === 'alloy' && type !== 'B2') ? buildStoichCycle(sp.atomCounts) : [];
  if (cycle.length > 1) {
    let rem = cycle.length / gcdInt(cycle.length, nx * ny * nz * basis.length);
    let f = 2;
    while (rem > 1 && f <= rem) {
      while (rem % f === 0) {
        if (nx <= ny && nx <= nz) nx *= f;
        else if (ny <= nx && ny <= nz) ny *= f;
        else nz *= f;
        rem /= f;
      }
      f += 1;
    }
  }

  let siteIdx = 0;
  const seen = new Set();
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      for (let iz = 0; iz < nz; iz++) {
        for (const bf of basis) {
          const zVal = cycle.length ? cycle[siteIdx % cycle.length] : bf.Z;
          siteIdx++;
          const key = `${zVal}:${(ix + bf.f[0]).toFixed(5)}:${(iy + bf.f[1]).toFixed(5)}:${(iz + bf.f[2]).toFixed(5)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const t = ELEMENTS_TENSOR[zVal - 1];
          const rad = cycle.length
            ? (t.radii?.metallic || t.radii?.covalentSingle || bf.radius || 1.2)
            : (bf.radius || t.radii?.metallic || 1.2);
          const cart = fracToCart(ix + bf.f[0], iy + bf.f[1], iz + bf.f[2]);
          atoms.push({
            Z: zVal,
            symbol: t.symbol,
            color: t.color,
            x: cart.x,
            y: cart.y,
            z: cart.z,
            radius: rad * 0.42,
            frac: bf.f,
          });
        }
      }
    }
  }

  // Center the supercell.
  const center = fracToCart(nx / 2, ny / 2, nz / 2);
  for (const at of atoms) { at.x -= center.x; at.y -= center.y; at.z -= center.z; }

  // Nearest-neighbour bonds.
  const bonds = [];
  const maxBonds = 700;
  for (let i = 0; i < atoms.length && bonds.length < maxBonds; i++) {
    for (let j = i + 1; j < atoms.length; j++) {
      const dx = atoms[i].x - atoms[j].x;
      const dy = atoms[i].y - atoms[j].y;
      const dz = atoms[i].z - atoms[j].z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 0.05 && d <= cutoff) {
        bonds.push([i, j, 1]);
        if (bonds.length >= maxBonds) break;
      }
    }
  }

  return {
    mode: 'crystal',
    formula: sp.formula,
    name: sp.name,
    lattice: type,
    latticeConstant: a,
    bAxis: b || null,
    cAxis: c || null,
    coordination: COORD[type] || null,
    packingFraction: PACKING[type] || null,
    atoms,
    bonds,
    supercell: n,
    description: describe(type, a, sp, tensors),
  };
}

function pickStructure(sp, tensors) {
  if (sp.kind === 'alloy') {
    const counts = sp.atomCounts || {};
    const total = tensors.reduce((s, t) => s + (counts[t.Z] || 1), 0) || tensors.length;
    const fractions = tensors.map(t => (counts[t.Z] || 1) / total);
    const pred = predictAlloyStructure(tensors, fractions);
    if (pred.lattice === 'B2') {
      const nearEqui = fractions.length === 2 && Math.abs(fractions[0] - 0.5) <= 0.05;
      if (!nearEqui) {
        return pred.vec < 7.05 ? 'BCC' : pred.vec <= 8.0 ? 'FCC' : 'HCP';
      }
    }
    return pred.lattice;
  }
  if (sp.kind === 'network') {
    const counts = sp.atomCounts || {};
    if (sp.formula === 'SiO2' || sp.formula === 'GeO2'
      || ((counts[14] === 1 || counts[32] === 1) && counts[8] === 2 && Object.keys(counts).length === 2)) {
      return 'quartz';
    }
    const en = (t) => t?.chiPauling ?? t?.chiAllen ?? 0;
    const dEN = tensors.length > 1 ? Math.abs(en(tensors[0]) - en(tensors[1])) : 0;
    return dEN > 1.05 ? 'rockSalt' : 'zincblende';
  }
  if (sp.kind === 'ionic-polyatomic') return 'ionic-polyatomic';
  if (sp.kind === 'ionic') {
    const counts = sp.atomCounts || {};
    // Cu(II) d⁹ Jahn–Teller distortion stabilizes monoclinic C2/c tenorite (square-planar CuO4).
    if (sp.formula === 'CuO' || (counts[29] === 1 && counts[8] === 1 && Object.keys(counts).length === 2)) {
      return 'tenorite';
    }
    const ions = sp.ions || [];
    const cat = ions.find(i => i.q > 0);
    const an = ions.find(i => i.q < 0);
    if (cat && an) {
      const cN = cat.n || 1, aN = an.n || 1;
      if (cN === 1 && aN === 1) return sp.lattice === 'CsCl' ? 'CsCl' : 'NaCl';
      if ((cN === 1 && aN === 2) || (cN === 2 && aN === 1)) return 'fluorite';
      if ((cN === 1 && aN === 3) || (cN === 3 && aN === 1)) return 'AX3';
      if ((cN === 2 && aN === 3) || (cN === 3 && aN === 2)) return 'corundum';
      if ((cN === 1 && aN === 4) || (cN === 4 && aN === 1)) return 'AX4';
      return 'ionic-stoich';
    }
    return sp.lattice === 'CsCl' ? 'CsCl' : sp.lattice === 'fluorite' ? 'fluorite' : 'NaCl';
  }
  if (sp.kind === 'ternary-oxide') return sp.lattice || 'perovskite';
  if (sp.kind === 'element') {
    const t = tensors[0];
    if (t?.nativeLattice) return t.nativeLattice;
    if (t && isMetal(t)) return 'FCC';
    if ([6, 14, 32].includes(t?.Z)) return 'DC';
    return null;
  }
  return null;
}

function tetraOffsets(zCenter, zLigand, bondLen) {
  const s = bondLen / Math.sqrt(3);
  const rC = ELEMENTS_TENSOR[zCenter - 1]?.radii?.covalentSingle || 0.9;
  const rL = ELEMENTS_TENSOR[zLigand - 1]?.radii?.covalentSingle || 0.7;
  return [
    { Z: zCenter, offset: [0, 0, 0], radius: rC },
    { Z: zLigand, offset: [s, s, s], radius: rL },
    { Z: zLigand, offset: [s, -s, -s], radius: rL },
    { Z: zLigand, offset: [-s, s, -s], radius: rL },
    { Z: zLigand, offset: [-s, -s, s], radius: rL },
  ];
}

function trigPlanarOffsets(zCenter, zLigand, bondLen) {
  const rC = ELEMENTS_TENSOR[zCenter - 1]?.radii?.covalentSingle || 0.75;
  const rL = ELEMENTS_TENSOR[zLigand - 1]?.radii?.covalentSingle || 0.65;
  const out = [{ Z: zCenter, offset: [0, 0, 0], radius: rC }];
  for (let k = 0; k < 3; k++) {
    const ang = (k * 2 * Math.PI) / 3;
    out.push({ Z: zLigand, offset: [bondLen * Math.cos(ang), bondLen * Math.sin(ang), 0], radius: rL });
  }
  return out;
}

function polyatomicIonOffsets(polyFormula, atomCounts) {
  switch (polyFormula) {
    case 'OH':
      return [
        { Z: 8, offset: [0, 0, -0.2], radius: 0.66 },
        { Z: 1, offset: [0, 0, 0.76], radius: 0.31 },
      ];
    case 'CN':
      return [
        { Z: 6, offset: [0, 0, -0.58], radius: 0.76 },
        { Z: 7, offset: [0, 0, 0.58], radius: 0.71 },
      ];
    case 'CO3':
      return trigPlanarOffsets(6, 8, 1.28);
    case 'NO3':
      return trigPlanarOffsets(7, 8, 1.24);
    case 'HCO3': {
      const base = trigPlanarOffsets(6, 8, 1.28);
      base.push({ Z: 1, offset: [1.53, 0.93, 0], radius: 0.31 });
      return base;
    }
    case 'SO4':
      return tetraOffsets(16, 8, 1.47);
    case 'HSO4': {
      const base = tetraOffsets(16, 8, 1.47);
      const s = 1.47 / Math.sqrt(3);
      base.push({ Z: 1, offset: [s + 0.96, s, s], radius: 0.31 });
      return base;
    }
    case 'PO4':
      return tetraOffsets(15, 8, 1.54);
    case 'ClO4':
      return tetraOffsets(17, 8, 1.44);
    case 'MnO4':
      return tetraOffsets(25, 8, 1.63);
    case 'CrO4':
      return tetraOffsets(24, 8, 1.65);
    case 'ClO3':
      return [
        { Z: 17, offset: [0, 0, 0.25], radius: 1.02 },
        { Z: 8, offset: [1.37, 0, -0.35], radius: 0.66 },
        { Z: 8, offset: [-0.685, 1.186, -0.35], radius: 0.66 },
        { Z: 8, offset: [-0.685, -1.186, -0.35], radius: 0.66 },
      ];
    case 'NH4':
      return tetraOffsets(7, 1, 1.02);
    case 'Cr2O7':
      return [
        { Z: 8, offset: [0, 0, 0], radius: 0.66 },
        { Z: 24, offset: [-1.55, 0, 0.35], radius: 1.25 },
        { Z: 24, offset: [1.55, 0, 0.35], radius: 1.25 },
        { Z: 8, offset: [-2.85, 0, 1.25], radius: 0.66 },
        { Z: 8, offset: [-2.05, 1.32, -0.45], radius: 0.66 },
        { Z: 8, offset: [-2.05, -1.32, -0.45], radius: 0.66 },
        { Z: 8, offset: [2.85, 0, 1.25], radius: 0.66 },
        { Z: 8, offset: [2.05, 1.32, -0.45], radius: 0.66 },
        { Z: 8, offset: [2.05, -1.32, -0.45], radius: 0.66 },
      ];
    default: {
      const entries = Object.entries(atomCounts || {}).map(([z, n]) => [Number(z), n]);
      if (!entries.length) return [{ Z: 8, offset: [0, 0, 0], radius: 0.7 }];
      entries.sort((a, b) => (a[0] === 8 || a[0] === 1 ? 1 : 0) - (b[0] === 8 || b[0] === 1 ? 1 : 0));
      const out = [];
      let placedCenter = false;
      const ligands = [];
      for (const [z, n] of entries) {
        for (let k = 0; k < n; k++) {
          if (!placedCenter) {
            out.push({ Z: z, offset: [0, 0, 0], radius: 0.9 });
            placedCenter = true;
          } else {
            ligands.push(z);
          }
        }
      }
      ligands.forEach((z, i) => {
        const phi = (i + 0.5) * Math.PI * (3 - Math.sqrt(5));
        const y = 1 - (2 * (i + 0.5)) / Math.max(1, ligands.length);
        const rxy = Math.sqrt(Math.max(0, 1 - y * y));
        const d = 1.35;
        out.push({ Z: z, offset: [d * Math.cos(phi) * rxy, d * y, d * Math.sin(phi) * rxy], radius: 0.66 });
      });
      return out;
    }
  }
}

function buildBasis(type, sp, tensors) {
  if (type === 'tenorite') {
    // Experimental monoclinic C2/c tenorite (CuO), Z = 4 (4 Cu + 4 O = 8 atoms).
    // a = 4.684 Å, b = 3.423 Å, c = 5.129 Å, β = 99.54° (square-planar CuO4 chains).
    const rCu = ionicRadius(ELEMENTS_TENSOR[28], 2);
    const rO = ionicRadius(ELEMENTS_TENSOR[7], -2);
    return {
      a: 4.684,
      b: 3.423,
      c: 5.129,
      betaDeg: 99.54,
      cutoff: 2.15,
      basis: [
        // Cu (4c)
        { Z: 29, f: [0.25, 0.25, 0.0], radius: rCu },
        { Z: 29, f: [0.75, 0.75, 0.0], radius: rCu },
        { Z: 29, f: [0.75, 0.25, 0.5], radius: rCu },
        { Z: 29, f: [0.25, 0.75, 0.5], radius: rCu },
        // O (4e, y = 0.4184)
        { Z: 8, f: [0.0, 0.4184, 0.25], radius: rO },
        { Z: 8, f: [0.0, 0.5816, 0.75], radius: rO },
        { Z: 8, f: [0.5, 0.9184, 0.25], radius: rO },
        { Z: 8, f: [0.5, 0.0816, 0.75], radius: rO },
      ],
    };
  }
  if (type === 'quartz') {
    // Experimental trigonal P3₁21 α-quartz (SiO2 / GeO2), Z = 3 (3 M + 6 O = 9 atoms).
    // a = 4.913 Å, c = 5.405 Å, γ = 120° (3D corner-sharing MO4 tetrahedral network).
    const isGe = sp.atomCounts?.[32] > 0;
    const zM = isGe ? 32 : 14;
    const scale = isGe ? 1.015 : 1.0;
    const rM = ELEMENTS_TENSOR[zM - 1]?.radii?.covalentSingle || 1.11;
    const rO = ELEMENTS_TENSOR[7]?.radii?.covalentSingle || 0.66;
    const u = 0.4697;
    const x = 0.4135, y = 0.2669, z = 0.1191;
    const wrap = (v) => ((v % 1) + 1) % 1;
    return {
      a: 4.913 * scale,
      b: 4.913 * scale,
      c: 5.405 * scale,
      gammaDeg: 120,
      cutoff: 1.85 * scale,
      basis: [
        // Si/Ge (3a)
        { Z: zM, f: [u, 0, 0], radius: rM },
        { Z: zM, f: [0, u, 2 / 3], radius: rM },
        { Z: zM, f: [wrap(-u), wrap(-u), 1 / 3], radius: rM },
        // O (6c)
        { Z: 8, f: [x, y, z], radius: rO },
        { Z: 8, f: [wrap(-y), wrap(x - y), wrap(z + 1 / 3)], radius: rO },
        { Z: 8, f: [wrap(y - x), wrap(-x), wrap(z + 2 / 3)], radius: rO },
        { Z: 8, f: [y, x, wrap(-z)], radius: rO },
        { Z: 8, f: [wrap(x - y), wrap(-y), wrap(2 / 3 - z)], radius: rO },
        { Z: 8, f: [wrap(-x), wrap(y - x), wrap(1 / 3 - z)], radius: rO },
      ],
    };
  }
  if (type === 'ionic-polyatomic') {
    const ions = sp.ions || [];
    const cat = ions.find(i => i.q > 0);
    const an = ions.find(i => i.q < 0);
    if (!cat || !an) return null;
    const nCat = cat.n || 1;
    const nAn = an.n || 1;
    const catT = ELEMENTS_TENSOR[cat.Z - 1];
    const rPlus = cat.poly
      ? (POLYATOMIC_RADII[cat.poly] || 1.48)
      : ionicRadius(catT, cat.q);
    const rMinus = an.poly
      ? (POLYATOMIC_RADII[an.poly] || 2.0)
      : ionicRadius(ELEMENTS_TENSOR[an.Z - 1], an.q);

    const catTemplate = cat.poly
      ? polyatomicIonOffsets(cat.poly, cat.atomCounts || sp.polyatomicCation?.atomCounts)
      : [{ Z: cat.Z, offset: [0, 0, 0], radius: rPlus }];
    const anTemplate = an.poly
      ? polyatomicIonOffsets(an.poly, an.atomCounts || sp.polyatomic?.atomCounts)
      : [{ Z: an.Z, offset: [0, 0, 0], radius: rMinus }];

    const maxR = (tpl, rIon) => Math.max(rIon * 0.6, ...tpl.map(t => Math.hypot(...t.offset) + 0.65));
    const Rcat = maxR(catTemplate, rPlus);
    const Ran = maxR(anTemplate, rMinus);

    let catSites, anSites, a;
    if (nCat === 1 && nAn === 1) {
      catSites = [[0, 0, 0]];
      anSites = [[0.5, 0.5, 0.5]];
      a = Math.max(
        2 * (rPlus + rMinus) / Math.sqrt(3),
        (Rcat + Ran + 1.6) / 0.866,
        2 * Math.max(Rcat, Ran) + 1.6,
      );
    } else if (nCat + nAn <= 8) {
      const grid = [
        [0, 0, 0], [0.5, 0.5, 0.5],
        [0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5],
        [0, 0.5, 0.5], [0.5, 0, 0.5], [0.5, 0.5, 0],
      ];
      catSites = grid.slice(0, nCat);
      anSites = grid.slice(nCat, nCat + nAn);
      a = Math.max(
        6.5,
        2.1 * (Rcat + Ran + 1.5),
        2.1 * (2 * Math.max(Rcat, Ran) + 1.4),
      );
    } else {
      const N = Math.ceil(Math.cbrt(nCat + nAn));
      const grid = [];
      for (let ix = 0; ix < N; ix++) {
        for (let iy = 0; iy < N; iy++) {
          for (let iz = 0; iz < N; iz++) grid.push([ix / N, iy / N, iz / N]);
        }
      }
      catSites = grid.slice(0, nCat);
      anSites = grid.slice(nCat, nCat + nAn);
      a = N * Math.max(3.5, Rcat + Ran + 1.5);
    }

    const basis = [];
    for (const s of catSites) {
      for (const part of catTemplate) {
        basis.push({
          Z: part.Z,
          f: [s[0] + part.offset[0] / a, s[1] + part.offset[1] / a, s[2] + part.offset[2] / a],
          radius: part.radius,
        });
      }
    }
    for (const s of anSites) {
      for (const part of anTemplate) {
        basis.push({
          Z: part.Z,
          f: [s[0] + part.offset[0] / a, s[1] + part.offset[1] / a, s[2] + part.offset[2] / a],
          radius: part.radius,
        });
      }
    }
    return { a, cutoff: Math.max(2.0, Math.min(3.5, 0.55 * a)), basis };
  }

  if (type === 'NaCl' || type === 'CsCl') {
    const ions = sp.ions || [];
    const cat = ions.find(i => i.q > 0);
    const an = ions.find(i => i.q < 0);
    if (!cat || !an) return null;
    const catT = ELEMENTS_TENSOR[cat.Z - 1];
    const anT = an.poly ? null : ELEMENTS_TENSOR[an.Z - 1];
    const anZ = an.poly ? Number(Object.keys(sp.polyatomic.atomCounts)[0]) : an.Z;
    const rPlus = ionicRadius(catT, cat.q);
    const rMinus = an.poly ? 1.8 : ionicRadius(anT, an.q);
    if (type === 'CsCl') {
      const a = 2 * (rPlus + rMinus) / Math.sqrt(3);
      return {
        a,
        cutoff: a * 0.9,
        basis: [
          { Z: cat.Z, f: [0, 0, 0], radius: rPlus },
          { Z: anZ, f: [0.5, 0.5, 0.5], radius: rMinus },
        ],
      };
    }
    const a = 2 * (rPlus + rMinus);
    const basis = [];
    for (const f of BASES.FCC) basis.push({ Z: anZ, f, radius: rMinus });
    for (const f of [[0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5], [0.5, 0.5, 0.5]]) {
      basis.push({ Z: cat.Z, f, radius: rPlus });
    }
    return { a, cutoff: a * 0.62, basis };
  }
  if (type === 'fluorite') {
    const ions = sp.ions || [];
    const cat = ions.find(i => i.q > 0);
    const an = ions.find(i => i.q < 0);
    if (!cat || !an) return null;
    const anZ = an.poly ? Number(Object.keys(sp.polyatomic.atomCounts)[0]) : an.Z;
    const rPlus = ionicRadius(ELEMENTS_TENSOR[cat.Z - 1], cat.q);
    const rMinus = an.poly ? 1.8 : ionicRadius(ELEMENTS_TENSOR[an.Z - 1], an.q);
    const swap = (cat.n || 1) > (an.n || 1);
    const minZ = swap ? anZ : cat.Z;
    const minR = swap ? rMinus : rPlus;
    const majZ = swap ? cat.Z : anZ;
    const majR = swap ? rPlus : rMinus;
    const a = 4 * (rPlus + rMinus) / Math.sqrt(3);
    const basis = [];
    for (const f of BASES.FCC) basis.push({ Z: minZ, f, radius: minR });
    for (const f of [[0.25, 0.25, 0.25], [0.75, 0.75, 0.25], [0.75, 0.25, 0.75], [0.25, 0.75, 0.75],
      [0.75, 0.75, 0.75], [0.25, 0.25, 0.75], [0.25, 0.75, 0.25], [0.75, 0.25, 0.25]]) {
      basis.push({ Z: majZ, f, radius: majR });
    }
    return { a, cutoff: a * 0.45, basis };
  }
  if (type === 'AX3' || type === 'corundum' || type === 'AX4' || type === 'ionic-stoich') {
    const ions = sp.ions || [];
    const cat = ions.find(i => i.q > 0);
    const an = ions.find(i => i.q < 0);
    if (!cat || !an) return null;
    const rPlus = ionicRadius(ELEMENTS_TENSOR[cat.Z - 1], cat.q);
    const rMinus = ionicRadius(ELEMENTS_TENSOR[an.Z - 1], an.q);
    const swap = (cat.n || 1) > (an.n || 1);
    const minZ = swap ? an.Z : cat.Z;
    const minR = swap ? rMinus : rPlus;
    const majZ = swap ? cat.Z : an.Z;
    const majR = swap ? rPlus : rMinus;
    if (type === 'AX3') {
      const a = Math.SQRT2 * (rPlus + rMinus);
      return {
        a,
        cutoff: a * 0.85,
        basis: [
          { Z: minZ, f: [0, 0, 0], radius: minR },
          { Z: majZ, f: [0, 0.5, 0.5], radius: majR },
          { Z: majZ, f: [0.5, 0, 0.5], radius: majR },
          { Z: majZ, f: [0.5, 0.5, 0], radius: majR },
        ],
      };
    }
    if (type === 'corundum') {
      const a = 4 * (rPlus + rMinus) / Math.sqrt(3);
      return {
        a,
        cutoff: a * 0.58,
        basis: [
          { Z: minZ, f: [0.25, 0.25, 0.25], radius: minR },
          { Z: minZ, f: [0.75, 0.75, 0.75], radius: minR },
          { Z: majZ, f: [0.5, 0, 0], radius: majR },
          { Z: majZ, f: [0, 0.5, 0], radius: majR },
          { Z: majZ, f: [0, 0, 0.5], radius: majR },
        ],
      };
    }
    if (type === 'AX4') {
      const a = 4 * (rPlus + rMinus) / Math.sqrt(3);
      return {
        a,
        cutoff: a * 0.58,
        basis: [
          { Z: minZ, f: [0.5, 0.5, 0.5], radius: minR },
          { Z: majZ, f: [0.25, 0.25, 0.25], radius: majR },
          { Z: majZ, f: [0.25, 0.75, 0.75], radius: majR },
          { Z: majZ, f: [0.75, 0.25, 0.75], radius: majR },
          { Z: majZ, f: [0.75, 0.75, 0.25], radius: majR },
        ],
      };
    }
    const cN = cat.n || 1, aN = an.n || 1;
    const N = Math.max(2, Math.ceil(Math.cbrt(cN + aN)));
    const a = N * Math.max(2.2, rPlus + rMinus);
    const basis = [];
    let idx = 0;
    for (let k = 0; k < cN; k++, idx++) {
      const ix = idx % N, iy = Math.floor(idx / N) % N, iz = Math.floor(idx / (N * N));
      basis.push({ Z: cat.Z, f: [ix / N, iy / N, iz / N], radius: rPlus });
    }
    for (let k = 0; k < aN; k++, idx++) {
      const ix = idx % N, iy = Math.floor(idx / N) % N, iz = Math.floor(idx / (N * N));
      basis.push({ Z: an.Z, f: [ix / N, iy / N, iz / N], radius: rMinus });
    }
    return { a, cutoff: (a / N) * 1.25, basis };
  }

  if (type === 'perovskite' || type === 'spinel' || type === 'olivine') {
    const sites = sp.oxideSites || [];
    const oT = ELEMENTS_TENSOR[7];
    const rO = ionicRadius(oT, -2);
    const catZ = sites.length
      ? sites.map(s => ({ Z: s.Z, q: s.q, n: s.n }))
      : Object.entries(sp.atomCounts || {})
          .filter(([z]) => Number(z) !== 8)
          .map(([z, n]) => ({ Z: Number(z), q: 2, n }));
    const aSite = catZ[0] || { Z: tensors[0]?.Z || 56, q: 2, n: 1 };
    const bSite = catZ[1] || catZ[0] || { Z: tensors[1]?.Z || 22, q: 4, n: 1 };
    const rA = ionicRadius(ELEMENTS_TENSOR[aSite.Z - 1], aSite.q);
    const rB = ionicRadius(ELEMENTS_TENSOR[bSite.Z - 1], bSite.q);

    // YBa2Cu3O7 (Pmmm orthorhombic triple-perovskite, exact 13-atom unit cell)
    const isYBCO = sp.formula === 'YBa2Cu3O7'
      || (sp.atomCounts?.[39] === 1 && sp.atomCounts?.[56] === 2 && sp.atomCounts?.[29] === 3 && sp.atomCounts?.[8] === 7);
    if (isYBCO) {
      const rY = ionicRadius(ELEMENTS_TENSOR[38], 3);
      const rBa = ionicRadius(ELEMENTS_TENSOR[55], 2);
      const rCu = ionicRadius(ELEMENTS_TENSOR[28], 2);
      const a = 3.85;
      const c = 11.68;
      return {
        a,
        c,
        cutoff: 2.85,
        basis: [
          { Z: 39, f: [0.5, 0.5, 0.5], radius: rY },          // Y
          { Z: 56, f: [0.5, 0.5, 0.184], radius: rBa },       // Ba
          { Z: 56, f: [0.5, 0.5, 0.816], radius: rBa },       // Ba
          { Z: 29, f: [0.0, 0.0, 0.0], radius: rCu },         // Cu(1) chain
          { Z: 29, f: [0.0, 0.0, 0.355], radius: rCu },       // Cu(2) plane
          { Z: 29, f: [0.0, 0.0, 0.645], radius: rCu },       // Cu(2) plane
          { Z: 8,  f: [0.0, 0.5, 0.0], radius: rO },          // O(1) chain
          { Z: 8,  f: [0.0, 0.0, 0.159], radius: rO },        // O(4) apical
          { Z: 8,  f: [0.0, 0.0, 0.841], radius: rO },        // O(4) apical
          { Z: 8,  f: [0.5, 0.0, 0.378], radius: rO },        // O(2) plane
          { Z: 8,  f: [0.5, 0.0, 0.622], radius: rO },        // O(2) plane
          { Z: 8,  f: [0.0, 0.5, 0.378], radius: rO },        // O(3) plane
          { Z: 8,  f: [0.0, 0.5, 0.622], radius: rO },        // O(3) plane
        ],
      };
    }

    // Spinel AB2O4 (Fd-3m primitive basis: 2 A tetrahedral, 4 B octahedral, 8 O)
    if (type === 'spinel') {
      const a = 4 * (rB + rO) / Math.sqrt(2) * 1.15;
      return {
        a,
        cutoff: a * 0.36,
        basis: [
          // Tetrahedral A (8a reduced)
          { Z: aSite.Z, f: [0.125, 0.125, 0.125], radius: rA },
          { Z: aSite.Z, f: [0.375, 0.375, 0.375], radius: rA },
          // Octahedral B (16d reduced)
          { Z: bSite.Z, f: [0.5, 0.5, 0.5], radius: rB },
          { Z: bSite.Z, f: [0.5, 0.75, 0.75], radius: rB },
          { Z: bSite.Z, f: [0.75, 0.5, 0.75], radius: rB },
          { Z: bSite.Z, f: [0.75, 0.75, 0.5], radius: rB },
          // Close-packed oxygen sublattice (32e, u = 0.25 ideal)
          { Z: 8, f: [0.25, 0.25, 0.25], radius: rO },
          { Z: 8, f: [0.25, 0.75, 0.75], radius: rO },
          { Z: 8, f: [0.75, 0.25, 0.75], radius: rO },
          { Z: 8, f: [0.75, 0.75, 0.25], radius: rO },
          { Z: 8, f: [0.0, 0.0, 0.5], radius: rO },
          { Z: 8, f: [0.0, 0.5, 0.0], radius: rO },
          { Z: 8, f: [0.5, 0.0, 0.0], radius: rO },
          { Z: 8, f: [0.25, 0.25, 0.75], radius: rO },
        ],
      };
    }

    // Olivine A2BO4 (Pnma orthorhombic cell: 4 A, 2 B, 8 O; a=4.76, b=10.20, c=5.99 Å)
    if (type === 'olivine') {
      const a = 4.76;
      const b = 10.20;
      const c = 5.99;
      return {
        a,
        b,
        c,
        cutoff: 2.35,
        basis: [
          // Octahedral A (M1 inversion + M2 mirror sites)
          { Z: aSite.Z, f: [0.0, 0.0, 0.0], radius: rA },
          { Z: aSite.Z, f: [0.5, 0.5, 0.5], radius: rA },
          { Z: aSite.Z, f: [0.99, 0.277, 0.25], radius: rA },
          { Z: aSite.Z, f: [0.51, 0.777, 0.75], radius: rA },
          // Tetrahedral B (4c sites)
          { Z: bSite.Z, f: [0.426, 0.094, 0.25], radius: rB },
          { Z: bSite.Z, f: [0.574, 0.906, 0.75], radius: rB },
          // Oxygen framework (O1, O2, O3 prototype positions)
          { Z: 8, f: [0.766, 0.092, 0.25], radius: rO },
          { Z: 8, f: [0.234, 0.908, 0.75], radius: rO },
          { Z: 8, f: [0.220, 0.447, 0.25], radius: rO },
          { Z: 8, f: [0.780, 0.553, 0.75], radius: rO },
          { Z: 8, f: [0.277, 0.163, 0.033], radius: rO },
          { Z: 8, f: [0.723, 0.837, 0.967], radius: rO },
          { Z: 8, f: [0.277, 0.163, 0.467], radius: rO },
          { Z: 8, f: [0.723, 0.837, 0.533], radius: rO },
        ],
      };
    }

    // Ideal cubic perovskite ABO3 (Pm-3m)
    const a = 2 * (rB + rO);
    const basis = [
      { Z: aSite.Z, f: [0, 0, 0], radius: rA },
      { Z: bSite.Z, f: [0.5, 0.5, 0.5], radius: rB },
      { Z: 8, f: [0.5, 0.5, 0], radius: rO },
      { Z: 8, f: [0.5, 0, 0.5], radius: rO },
      { Z: 8, f: [0, 0.5, 0.5], radius: rO },
    ];
    const extraSites = [[0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5]];
    for (let k = 2; k < catZ.length && k - 2 < extraSites.length; k++) {
      const c = catZ[k];
      basis.push({ Z: c.Z, f: extraSites[k - 2], radius: ionicRadius(ELEMENTS_TENSOR[c.Z - 1], c.q) });
    }
    return { a, cutoff: a * 0.58, basis };
  }

  if (type === 'rockSalt') {
    const A = tensors[0], B = tensors[1] || tensors[0];
    const rA = A.radii?.covalentSingle || 1.2;
    const rB = B.radii?.covalentSingle || 1.2;
    const a = 2 * (rA + rB);
    const basis = [];
    for (const f of BASES.FCC) basis.push({ Z: A.Z, f, radius: rA });
    for (const f of [[0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5], [0.5, 0.5, 0.5]]) {
      basis.push({ Z: B.Z, f, radius: rB });
    }
    return { a, cutoff: a * 0.62, basis };
  }

  if (type === 'zincblende') {
    const A = tensors[0], B = tensors[1] || tensors[0];
    const rA = A.radii?.covalentSingle || 1.2;
    const rB = B.radii?.covalentSingle || 1.2;
    const a = 4 * (rA + rB) / Math.sqrt(3);
    const basis = [];
    for (const f of BASES.FCC) basis.push({ Z: A.Z, f, radius: rA });
    for (const f of [[0.25, 0.25, 0.25], [0.25, 0.75, 0.75], [0.75, 0.25, 0.75], [0.75, 0.75, 0.25]]) {
      basis.push({ Z: B.Z, f, radius: rB });
    }
    return { a, cutoff: a * 0.45, basis };
  }

  // Ordered B2 (CsCl-type) alloy — NiTi, TiFe, etc.
  if (type === 'B2') {
    const A = tensors[0], B = tensors[1] || tensors[0];
    const rA = A.radii?.metallic || A.radii?.covalentSingle || 1.2;
    const rB = B.radii?.metallic || B.radii?.covalentSingle || 1.2;
    const a = 2 * (rA + rB) / Math.sqrt(3);
    return {
      a,
      cutoff: a * 0.9,
      basis: [
        { Z: A.Z, f: [0, 0, 0], radius: rA },
        { Z: B.Z, f: [0.5, 0.5, 0.5], radius: rB },
      ],
    };
  }

  // Metals and covalent networks. Alloys distribute species over the basis.
  const t = tensors[0];
  let r = t?.radii?.metallic || t?.radii?.covalentSingle || 1.3;
  if (sp.kind === 'alloy' && sp.atomCounts) {
    const entries = Object.entries(sp.atomCounts).map(([z, n]) => [ELEMENTS_TENSOR[Number(z) - 1], n]).filter(([el]) => el);
    const total = entries.reduce((s, [, n]) => s + n, 0);
    if (total > 0) {
      r = entries.reduce((s, [el, n]) => s + (el.radii?.metallic || el.radii?.covalentSingle || 1.3) * (n / total), 0);
    }
  }
  const speciesFor = (i) => {
    if (sp.kind === 'alloy' && tensors.length > 1) return tensors[i % tensors.length];
    return t;
  };
  if (type === 'FCC') {
    const a = 2 * Math.SQRT2 * r;
    return { a, cutoff: a * 0.72, basis: BASES.FCC.map((f, i) => { const s = speciesFor(i); return { Z: s.Z, f, radius: s.radii?.metallic || r }; }) };
  }
  if (type === 'BCC') {
    const a = 4 * r / Math.sqrt(3);
    return { a, cutoff: a * 0.88, basis: BASES.BCC.map((f, i) => { const s = speciesFor(i); return { Z: s.Z, f, radius: s.radii?.metallic || r }; }) };
  }
  if (type === 'HCP') {
    const a = 2 * r, c = 1.633 * a;
    return { a, c, cutoff: a * 1.15, basis: BASES.HCP.map((f, i) => { const s = speciesFor(i); return { Z: s.Z, f, radius: s.radii?.metallic || r }; }) };
  }
  if (type === 'DC') {
    const a = 8 * r / Math.sqrt(3);
    return { a, cutoff: a * 0.45, basis: BASES.DC.map(f => ({ Z: t.Z, f, radius: r })) };
  }
  if (type === 'SC') {
    const a = 2 * r;
    return { a, cutoff: a * 1.05, basis: BASES.SC.map(f => ({ Z: t.Z, f, radius: r })) };
  }
  return null;
}

function describe(type, a, sp, tensors) {
  const names = {
    FCC: 'face-centred cubic', BCC: 'body-centred cubic', B2: 'ordered B2 (CsCl-type)', HCP: 'hexagonal close-packed',
    SC: 'simple cubic', DC: 'diamond cubic', zincblende: 'zinc-blende (ZnS-type)', rockSalt: 'rock-salt (TiN-type)', NaCl: 'rock-salt (NaCl-type)',
    CsCl: 'caesium-chloride (CsCl-type)', fluorite: 'fluorite (CaF₂-type)',
    perovskite: 'perovskite (ABO₃, Pm-3m)', spinel: 'spinel (AB₂O₄, Fd-3m)', olivine: 'olivine (A₂BO₄, Pnma)',
    ybco: 'orthorhombic triple-perovskite (YBa₂Cu₃O₇, Pmmm)',
    tenorite: 'tenorite (monoclinic C2/c, square-planar CuO₄)',
    quartz: 'α-quartz (trigonal P3₁21, 3D tetrahedral SiO₄ network)',
    AX3: 'cubic trihalide/hydride (AX₃)', corundum: 'sesquioxide (A₂X₃)', AX4: 'tetrahedral crystal (AX₄)',
    'ionic-stoich': 'stoichiometric ionic lattice', 'ionic-polyatomic': 'polyatomic ionic lattice',
  };
  const t = tensors[0];
  return `${sp.formula} crystallises as ${names[type] || type}; a = ${a.toFixed(3)} Å, coordination ${COORD[type] || '—'}.${t?.nativeLattice ? ` Native ${t.symbol} lattice: ${t.nativeLattice}.` : ''}`;
}
