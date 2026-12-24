// engine/formula.js
// ============================================================================
// Formula parsing and composition arithmetic. Turns "Ca(OH)2", "Fe2O3" or
// "CuSO4·5H2O" into exact element counts keyed by atomic number.
// ============================================================================

import { TENSOR_BY_SYMBOL } from '../../data/elements_tensor.js';

function symbolToZ(sym) {
  const t = TENSOR_BY_SYMBOL[sym];
  if (!t) throw new Error(`Unknown element symbol: ${sym}`);
  return t.Z;
}

function cleanNumber(v) {
  const rounded = Number(v.toPrecision(12));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function isHydrateDot(cleaned, dotIndex, precedingNumStr) {
  const after = cleaned.slice(dotIndex + 1);
  if (/^[A-Z([]/.test(after)) {
    return /^(?:H2O|D2O)(?:$|[·.])/.test(after);
  }
  const hm = after.match(/^(\d+(?:\.\d+)?)(H2O|D2O)(?:$|[·.])/);
  return !!(hm && precedingNumStr !== '0');
}

function splitAdducts(src) {
  const segments = [];
  let depth = 0;
  let lastNumStr = '';
  let segStart = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(' || ch === '[') {
      depth += 1;
      lastNumStr = '';
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
      lastNumStr = '';
    } else if (depth === 0 && ch === '·') {
      segments.push(src.slice(segStart, i));
      segStart = i + 1;
      lastNumStr = '';
    } else if (depth === 0 && ch === '.' && isHydrateDot(src, i, lastNumStr)) {
      segments.push(src.slice(segStart, i));
      segStart = i + 1;
      lastNumStr = '';
    } else if (/\d/.test(ch)) {
      lastNumStr += ch;
    } else if (ch === '.') {
      lastNumStr += ch;
    } else {
      lastNumStr = '';
    }
  }
  segments.push(src.slice(segStart));
  return segments;
}

function readMultiplier(src, i) {
  const intMatch = src.slice(i).match(/^\d+/);
  let numStr = intMatch ? intMatch[0] : '';
  let consumed = numStr.length;
  if (src[i + consumed] === '.' && !isHydrateDot(src, i + consumed, numStr)) {
    const decMatch = src.slice(i + consumed).match(/^\.\d+/);
    if (decMatch) {
      numStr += decMatch[0];
      consumed += decMatch[0].length;
    }
  }
  if (!consumed) return { mult: 1, consumed: 0 };
  const mult = Number(numStr);
  if (!Number.isFinite(mult) || mult <= 0) {
    throw new Error(`Invalid multiplier "${numStr}" in formula.`);
  }
  return { mult, consumed };
}

function parseSingleSegment(src) {
  if (!src) throw new Error('Empty formula segment.');
  const stack = [{}];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];

    if (ch === '(' || ch === '[') {
      stack.push({});
      i += 1;
      continue;
    }

    if (ch === ')' || ch === ']') {
      if (stack.length < 2) throw new Error('Unbalanced parentheses in formula.');
      const group = stack.pop();
      i += 1;
      const { mult, consumed } = readMultiplier(src, i);
      i += consumed;
      const cur = stack[stack.length - 1];
      for (const [z, n] of Object.entries(group)) {
        cur[z] = cleanNumber((cur[z] || 0) + n * mult);
      }
      continue;
    }

    const elemMatch = src.slice(i).match(/^([A-Z][a-z]?)/);
    if (!elemMatch) throw new Error(`Cannot parse formula near "${src.slice(i)}"`);
    const z = symbolToZ(elemMatch[1]);
    i += elemMatch[1].length;
    const { mult: count, consumed } = readMultiplier(src, i);
    i += consumed;
    const cur = stack[stack.length - 1];
    cur[z] = cleanNumber((cur[z] || 0) + count);
  }
  if (stack.length !== 1) throw new Error('Unbalanced parentheses in formula.');
  const atomCounts = stack[0];
  if (!Object.keys(atomCounts).length) throw new Error('Formula contains no atoms.');
  return atomCounts;
}

/**
 * Parse a chemical formula.
 * @param {string} formula e.g. "Ca(OH)2", "[Fe(CN)6]4-", "CuSO4·5H2O"
 * @returns {{formula:string, atomCounts:Record<number,number>, charge:number, elements:number[]}}
 */
export function parseFormula(formula, charge = 0) {
  if (!formula || typeof formula !== 'string') throw new Error('Formula must be a non-empty string.');
  const trimmed = formula.trim();
  if (!trimmed) throw new Error('Formula must be a non-empty string.');

  // Normalize spaces around hydrate midpoint (·) and brackets, then reject
  // any remaining internal whitespace (e.g. "CuSO4 5H2O").
  let src = trimmed
    .replace(/\s*·\s*/g, '·')
    .replace(/\s*([()[\]])\s*/g, '$1');
  if (/\s/.test(src)) {
    throw new Error(`Ambiguous whitespace in formula "${trimmed}". Use "·" for hydrates (e.g. "CuSO4·5H2O").`);
  }

  // Trailing charge: "SO4^2-", "Fe3+", "[Fe(CN)6]4-"
  const chargeMatch = src.match(/\^?(\d*)([+-])$/);
  if (chargeMatch) {
    const magnitude = chargeMatch[1] === '' ? 1 : parseInt(chargeMatch[1], 10);
    charge += (chargeMatch[2] === '-' ? -1 : 1) * magnitude;
    src = src.slice(0, chargeMatch.index);
  }

  const segments = splitAdducts(src);
  const atomCounts = {};
  segments.forEach((seg, idx) => {
    if (!seg) throw new Error('Hydrate separator must be followed by a formula.');
    let mult = 1;
    let body = seg;
    if (idx > 0) {
      const hm = seg.match(/^(\d+(?:\.\d+)?)?(.*)$/);
      if (!hm || !hm[2]) throw new Error('Hydrate separator must be followed by a formula.');
      mult = hm[1] ? Number(hm[1]) : 1;
      if (!Number.isFinite(mult) || mult <= 0) {
        throw new Error(`Invalid hydrate multiplier "${hm[1]}".`);
      }
      body = hm[2];
    }
    const segCounts = parseSingleSegment(body);
    for (const [z, n] of Object.entries(segCounts)) {
      atomCounts[z] = cleanNumber((atomCounts[z] || 0) + n * mult);
    }
  });

  if (!Object.keys(atomCounts).length) throw new Error('Formula contains no atoms.');
  return {
    formula: formatFormula(atomCounts, charge),
    atomCounts,
    charge,
    elements: Object.keys(atomCounts).map(Number).sort((a, b) => a - b),
  };
}

/** Render atom counts back into a canonical formula string. */
export function formatFormula(atomCounts, charge = 0) {
  const entries = Object.entries(atomCounts)
    .map(([z, n]) => [Number(z), n]);
  const hasC = entries.some(([z]) => z === 6);
  const hasO = entries.some(([z]) => z === 8);
  const hasHydrideFormer = entries.some(([z]) => [7, 15, 33, 51, 83].includes(z));
  const hasMetalOrMetalloid = entries.some(([z]) => {
    const c = TENSOR_BY_SYMBOL[zSym(z)]?.category || '';
    return ['alkali-metal', 'alkaline-earth', 'transition-metal', 'post-transition-metal',
      'lanthanide', 'actinide', 'metalloid'].includes(c);
  });
  const rank = (z) => {
    if (z === 6) return 0;
    if (z === 1) {
      if (hasC) return 1;
      // Oxyacids keep H first (HNO3, H3PO4); saline hydrides and main-group
      // hydrides put H last (NaH, CaH2, B2H6, SiH4, PH3, NH3).
      if (hasO && hasHydrideFormer) return 1;
      if (hasHydrideFormer || hasMetalOrMetalloid) return 4;
      return 1;
    }
    const t = TENSOR_BY_SYMBOL[zSym(z)];
    const c = t?.category || '';
    if (['alkali-metal', 'alkaline-earth', 'transition-metal', 'post-transition-metal', 'lanthanide', 'actinide'].includes(c)) return 2;
    return 3;
  };
  entries.sort((a, b) => {
    const ra = rank(a[0]), rb = rank(b[0]);
    if (ra !== rb) return ra - rb;
    const ea = TENSOR_BY_SYMBOL[zSym(a[0])]?.chiPauling ?? 0;
    const eb = TENSOR_BY_SYMBOL[zSym(b[0])]?.chiPauling ?? 0;
    if (ea !== eb) return ea - eb;
    return zSym(a[0]).localeCompare(zSym(b[0]));
  });
  let out = entries.map(([z, n]) => `${zSym(z)}${n === 1 ? '' : n}`).join('');
  if (charge) out += charge > 0 ? `^${charge === 1 ? '' : charge}+` : `^${Math.abs(charge) === 1 ? '' : Math.abs(charge)}-`;
  return out;
}

function zSym(z) {
  // Reverse lookup built once.
  if (!zSym.cache) {
    zSym.cache = {};
    for (const [sym, t] of Object.entries(TENSOR_BY_SYMBOL)) zSym.cache[t.Z] = sym;
  }
  return zSym.cache[z];
}

export function addCompositions(...comps) {
  const out = {};
  for (const c of comps) for (const [z, n] of Object.entries(c)) out[z] = (out[z] || 0) + n;
  return out;
}

export function scaleComposition(comp, k) {
  const out = {};
  for (const [z, n] of Object.entries(comp)) out[z] = n * k;
  return out;
}

/** Molar mass (g/mol) of a composition. */
export function molarMass(atomCounts) {
  let m = 0;
  for (const [z, n] of Object.entries(atomCounts)) {
    const t = TENSOR_BY_SYMBOL[zSym(Number(z))];
    m += (t?.mass || 0) * n;
  }
  return m;
}
