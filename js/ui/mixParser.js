// js/ui/mixParser.js
// ============================================================================
// Direct chemical formula / mix input parser for Chemiverse's Reaction Crucible.
//
// MOLE CONVENTION (matches js/engine/species.js & react()):
//   The reactor expects `moles` of each element's STANDARD-STATE elemental
//   species:
//     • Diatomics (H2, N2, O2, F2, Cl2, Br2, I2): elementalMoles = atomMoles / 2
//     • Phosphorus (P4):                          elementalMoles = atomMoles / 4
//     • Sulfur (S8):                              elementalMoles = atomMoles / 8
//     • All other elements (monatomic):           elementalMoles = atomMoles
//
//   Examples:
//     "Fe + O2"     -> [{ symbol: 'Fe', moles: 1 }, { symbol: 'O', moles: 1 }]
//     "2 H2 + O2"   -> [{ symbol: 'H', moles: 2 }, { symbol: 'O', moles: 1 }]
//     "H2SO4"       -> [{ symbol: 'H', moles: 1 }, { symbol: 'S', moles: 0.125 }, { symbol: 'O', moles: 2 }]
//     "CaCO3"       -> [{ symbol: 'Ca', moles: 1 }, { symbol: 'C', moles: 1 }, { symbol: 'O', moles: 1.5 }]
//     "Xe + F2"     -> [{ symbol: 'Xe', moles: 1 }, { symbol: 'F', moles: 1 }]
//     "Ni:1,Ti:1"   -> [{ symbol: 'Ni', moles: 1 }, { symbol: 'Ti', moles: 1 }] (explicit species moles)
// ============================================================================

import { TENSOR_BY_SYMBOL } from '../../data/elements_tensor.js';

export const STANDARD_STATE_STOICH = Object.freeze({
  H: 2,
  N: 2,
  O: 2,
  F: 2,
  Cl: 2,
  Br: 2,
  I: 2,
  P: 4,
  S: 8,
});

const SUBSCRIPT_MAP = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
};

function normalizeDigits(str) {
  return String(str).replace(/[₀-₉]/g, (ch) => SUBSCRIPT_MAP[ch] || ch);
}

function cleanNumber(value) {
  const rounded = Number(value.toPrecision(10));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function formatNormalized(entries) {
  return entries
    .map(({ symbol, moles }) => `${symbol}:${cleanNumber(moles)}`)
    .join(',');
}

/**
 * Parse explicit `Sym:moles, Sym:moles` notation.
 * Preserves the exact standard-state elemental species moles provided.
 */
function parseColonPairs(raw) {
  const parts = raw
    .split(/[,;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (!parts.length) {
    return { ok: false, error: 'Enter at least one element pair such as Ni:1,Ti:1.' };
  }

  const totals = new Map();
  for (const part of parts) {
    const pieces = part.split(':').map((s) => s.trim());
    if (pieces.length !== 2 || !pieces[0]) {
      return { ok: false, error: `Invalid pair "${part}". Expected format like Ni:1,Ti:1.` };
    }
    const [symbol, molesStr] = pieces;
    if (!TENSOR_BY_SYMBOL[symbol]) {
      return { ok: false, error: `Unknown element symbol "${symbol}".` };
    }
    const moles = molesStr === '' ? 1 : Number(molesStr);
    if (!Number.isFinite(moles) || moles <= 0) {
      return { ok: false, error: `Invalid mole amount "${molesStr}" for ${symbol}. Must be a positive number.` };
    }
    totals.set(symbol, cleanNumber((totals.get(symbol) || 0) + moles));
  }

  const entries = [...totals.entries()].map(([symbol, moles]) => ({ symbol, moles }));
  return { ok: true, entries, normalized: formatNormalized(entries) };
}

/**
 * Check if an ASCII dot at `dotIndex` in `cleaned` starts a hydrate suffix
 * (e.g. `CuSO4.5H2O`, `CaSO4.0.5H2O`, `Fe2O3.H2O`) rather than a decimal
 * stoichiometry (e.g. `Fe1.5TiO3`, `Ca1.5TiO3`, `Fe0.5O1.5`, `Ba0.8Sr0.2TiO3`).
 */
function isHydrateDot(cleaned, dotIndex, precedingNumStr) {
  if (precedingNumStr === '0') return false;
  const after = cleaned.slice(dotIndex + 1);
  return /^(\d+(?:\.\d+)?)?(?:H2O|D2O)(?:$|[·.])/.test(after);
}

/**
 * Split a cleaned formula string on top-level `·` adduct separators.
 */
function splitTopLevelAdducts(cleaned) {
  const segments = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (ch === '·' && depth === 0) {
      segments.push(cleaned.slice(start, i));
      start = i + 1;
    }
  }
  segments.push(cleaned.slice(start));
  return segments;
}

/**
 * Parse one `·`-free formula segment (which may still contain ASCII `.` hydrate
 * suffixes such as `CuSO4.5H2O`) into atom counts.
 */
function parseAdductSegment(segment, src) {
  const totalAtoms = new Map();
  let curMap = new Map();
  let curMult = 1;
  let stack = [curMap];
  let i = 0;

  const flushCurrent = () => {
    for (const [sym, count] of curMap.entries()) {
      totalAtoms.set(sym, (totalAtoms.get(sym) || 0) + count * curMult);
    }
    curMap = new Map();
    curMult = 1;
    stack = [curMap];
  };

  while (i < segment.length) {
    const ch = segment[i];

    // ASCII hydrate separator (e.g. CuSO4.5H2O, CuSO4.5H2O.2H2O)
    if (ch === '.') {
      if (stack.length !== 1 || curMap.size === 0) {
        return { ok: false, error: `Invalid hydrate notation near "${segment.slice(i)}" in "${src}".` };
      }
      flushCurrent();
      i += 1;
      const multMatch = segment.slice(i).match(/^(\d+(?:\.\d+)?)?/);
      const multStr = multMatch?.[1] || '';
      curMult = multStr ? Number(multStr) : 1;
      i += multStr.length;
      if (!Number.isFinite(curMult) || curMult <= 0) {
        return { ok: false, error: `Invalid hydrate multiplier "${multStr}" in "${src}".` };
      }
      if (i >= segment.length) {
        return { ok: false, error: `Invalid hydrate notation near "." in "${src}".` };
      }
      continue;
    }

    if (ch === '·') {
      return { ok: false, error: `Hydrate separator "·" cannot appear inside parentheses in "${src}".` };
    }

    if (ch === '(' || ch === '[') {
      stack.push(new Map());
      i += 1;
      continue;
    }

    if (ch === ')' || ch === ']') {
      if (stack.length < 2) {
        return { ok: false, error: `Unbalanced closing "${ch}" in "${src}".` };
      }
      const group = stack.pop();
      i += 1;
      const intMatch = segment.slice(i).match(/^\d+/);
      let numStr = intMatch ? intMatch[0] : '';
      let consumed = numStr.length;
      if (segment[i + consumed] === '.' && !isHydrateDot(segment, i + consumed, numStr)) {
        const decMatch = segment.slice(i + consumed).match(/^\.\d+/);
        if (decMatch) {
          numStr += decMatch[0];
          consumed += decMatch[0].length;
        }
      }
      const mult = numStr ? Number(numStr) : 1;
      if (consumed) i += consumed;
      if (!Number.isFinite(mult) || mult <= 0) {
        return { ok: false, error: `Invalid group multiplier near "${segment.slice(i)}".` };
      }
      const cur = stack[stack.length - 1];
      for (const [sym, count] of group.entries()) {
        cur.set(sym, (cur.get(sym) || 0) + count * mult);
      }
      continue;
    }

    const elemMatch = segment.slice(i).match(/^([A-Z][a-z]?)/);
    if (!elemMatch) {
      return { ok: false, error: `Cannot parse formula near "${segment.slice(i)}".` };
    }
    const symbol = elemMatch[1];
    if (!TENSOR_BY_SYMBOL[symbol]) {
      return { ok: false, error: `Unknown element symbol "${symbol}".` };
    }
    i += symbol.length;

    const intMatch = segment.slice(i).match(/^\d+/);
    let numStr = intMatch ? intMatch[0] : '';
    let consumed = numStr.length;
    if (segment[i + consumed] === '.' && !isHydrateDot(segment, i + consumed, numStr)) {
      const decMatch = segment.slice(i + consumed).match(/^\.\d+/);
      if (decMatch) {
        numStr += decMatch[0];
        consumed += decMatch[0].length;
      }
    }
    const count = numStr ? Number(numStr) : 1;
    if (consumed) i += consumed;
    if (!Number.isFinite(count) || count <= 0) {
      return { ok: false, error: `Invalid subscript "${numStr}" for ${symbol}.` };
    }

    const cur = stack[stack.length - 1];
    cur.set(symbol, (cur.get(symbol) || 0) + count);
  }

  if (stack.length !== 1) {
    return { ok: false, error: `Unbalanced parentheses in "${src}".` };
  }
  if (!curMap.size) {
    return { ok: false, error: `Formula "${src}" contains an empty hydrate segment.` };
  }
  flushCurrent();

  return { ok: true, atoms: totalAtoms };
}

/**
 * Parse a single chemical formula (no leading reaction coefficient) into
 * raw atom counts keyed by element symbol.
 */
function parseFormulaAtoms(src) {
  const trimmed = String(src || '').trim();
  if (!trimmed) return { ok: false, error: 'Empty chemical formula.' };

  // Normalize spaces around explicit hydrate separators (·) and brackets,
  // then reject any remaining internal whitespace (e.g. "CuSO4 5H2O").
  const normalizedSpaces = trimmed
    .replace(/\s*·\s*/g, '·')
    .replace(/\s*([()[\]])\s*/g, '$1');
  if (/\s/.test(normalizedSpaces)) {
    return {
      ok: false,
      error: `Ambiguous space in formula "${trimmed}". Use "+" to separate reactants or "·" for hydrates (e.g. "CuSO4·5H2O").`,
    };
  }

  const segments = splitTopLevelAdducts(normalizedSpaces);
  const atoms = new Map();

  for (let segIdx = 0; segIdx < segments.length; segIdx++) {
    const seg = segments[segIdx];
    if (!seg) {
      return { ok: false, error: `Invalid hydrate notation in "${trimmed}".` };
    }

    let segMult = 1;
    let formulaBody = seg;
    if (segIdx > 0) {
      const hm = seg.match(/^(\d+(?:\.\d+)?)?(.*)$/);
      if (!hm || !hm[2]) {
        return { ok: false, error: `Invalid hydrate notation near "·${seg}".` };
      }
      segMult = hm[1] ? Number(hm[1]) : 1;
      if (!Number.isFinite(segMult) || segMult <= 0) {
        return { ok: false, error: `Invalid hydrate multiplier "${hm[1]}".` };
      }
      formulaBody = hm[2];
    }

    const parsed = parseAdductSegment(formulaBody, trimmed);
    if (!parsed.ok) return parsed;
    for (const [sym, count] of parsed.atoms.entries()) {
      atoms.set(sym, (atoms.get(sym) || 0) + count * segMult);
    }
  }

  if (!atoms.size) {
    return { ok: false, error: `Formula "${src}" contains no elements.` };
  }

  return { ok: true, atoms };
}

/**
 * Parse a free-form formula, equation reactant side, or `Sym:moles` mix string
 * into standard-state elemental species entries compatible with `react()`.
 *
 * @param {string} raw
 * @returns {{ ok: true, entries: Array<{ symbol: string, moles: number }>, normalized: string } | { ok: false, error: string }}
 */
export function parseMixInput(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Please enter a formula or mix such as "Fe + O2" or "H2SO4".' };
  }

  let input = normalizeDigits(raw).trim();
  if (!input) {
    return { ok: false, error: 'Please enter a formula or mix such as "Fe + O2" or "H2SO4".' };
  }

  // If a full equation was pasted, keep the reactant (left-hand) side.
  const arrowParts = input.split(/->|→|=>|=/);
  if (arrowParts.length > 1) {
    input = arrowParts[0].trim();
    if (!input) {
      return { ok: false, error: 'No reactants found before the arrow.' };
    }
  }

  // Explicit `Sym:moles, Sym:moles` format preserves standard-state moles directly.
  if (input.includes(':')) {
    return parseColonPairs(input);
  }

  // Split on `+` into stoichiometric terms like "2 H2" and "O2".
  const terms = input
    .split('+')
    .map((t) => t.trim())
    .filter(Boolean);

  if (!terms.length) {
    return { ok: false, error: 'Enter at least one valid species (e.g. "2 H2 + O2").' };
  }

  const atomTotals = new Map();
  for (const term of terms) {
    const coefMatch = term.match(/^(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)\s*\*?\s*(.+)$/);
    let coef = 1;
    let formulaPart = term;
    if (coefMatch) {
      const rawCoef = coefMatch[1].replace(/\s+/g, '');
      if (rawCoef.includes('/')) {
        const [num, den] = rawCoef.split('/').map(Number);
        if (!den) {
          return { ok: false, error: `Invalid fraction coefficient "${rawCoef}".` };
        }
        coef = num / den;
      } else {
        coef = Number(rawCoef);
      }
      formulaPart = coefMatch[2].trim();
    }

    if (!Number.isFinite(coef) || coef <= 0) {
      return { ok: false, error: `Invalid coefficient in term "${term}".` };
    }

    const parsed = parseFormulaAtoms(formulaPart);
    if (!parsed.ok) return parsed;

    for (const [symbol, count] of parsed.atoms.entries()) {
      atomTotals.set(symbol, (atomTotals.get(symbol) || 0) + count * coef);
    }
  }

  // Convert raw atom counts to standard-state elemental species moles.
  const entries = [];
  for (const [symbol, atomMoles] of atomTotals.entries()) {
    const stoich = STANDARD_STATE_STOICH[symbol] || 1;
    entries.push({
      symbol,
      moles: cleanNumber(atomMoles / stoich),
    });
  }

  return {
    ok: true,
    entries,
    normalized: formatNormalized(entries),
  };
}
