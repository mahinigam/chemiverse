// js/ui/urlState.js
// ============================================================================
// Shareable URL hash encoding/decoding and localStorage recent-runs ring buffer.
// Safe to import and invoke in Node (guards window & localStorage cleanly).
// ============================================================================

import { TENSOR_BY_SYMBOL } from '../../data/elements_tensor.js';

export const MAX_RECENT_RUNS = 6;
const STORAGE_KEY = 'chemiverse:recentRuns';

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function cleanNum(value, digits = 6) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const rounded = Number(n.toFixed(digits));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function cleanMoles(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const rounded = n >= 1e-4 ? Number(n.toFixed(6)) : Number(n.toPrecision(6));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function normalizeStagedList(staged) {
  const out = [];
  if (!staged) return out;

  const iter = staged instanceof Map
    ? staged.entries()
    : Array.isArray(staged)
      ? staged
      : typeof staged === 'object'
        ? Object.entries(staged)
        : [];

  for (const item of iter) {
    let symbol;
    let moles;
    if (Array.isArray(item)) {
      [symbol, moles] = item;
    } else if (item && typeof item === 'object') {
      symbol = item.symbol;
      moles = item.moles;
    }
    const sym = String(symbol || '').trim();
    const num = Number(moles);
    if (!sym || !TENSOR_BY_SYMBOL[sym]) continue;
    if (!Number.isFinite(num) || num <= 0) continue;
    out.push([sym, cleanMoles(num)]);
  }
  return out;
}

/**
 * Encode reaction state into a shareable URL hash: `#mix=...&T=...&P=...&sc=...`
 *
 * @param {{ staged?: Map<string, number>|Array, T?: number, logP?: number, supercell?: number }} state
 * @returns {string}
 */
export function encodeShareHash({ staged, T = 298, logP = 0, supercell = 2 } = {}) {
  const pairs = normalizeStagedList(staged);
  const mix = pairs.map(([symbol, moles]) => `${symbol}:${moles}`).join(',');
  const tVal = Math.round(clamp(Number(T) || 298, 1, 6000));
  const pVal = cleanNum(clamp(Number(logP) || 0, -6, 6), 3);
  const scVal = Math.round(clamp(Number(supercell) || 2, 1, 4));

  const params = new URLSearchParams();
  if (mix) params.set('mix', mix);
  params.set('T', String(tVal));
  params.set('P', String(pVal));
  params.set('sc', String(scVal));
  return `#${params.toString()}`;
}

/**
 * Decode a shareable URL hash back into reaction state.
 * Returns `null` when no valid mix is present.
 *
 * @param {string} [hash]
 * @returns {{ staged: Array<[string, number]>, T: number, logP: number, supercell: number } | null}
 */
export function decodeShareHash(hash = typeof window !== 'undefined' ? window.location.hash : '') {
  if (typeof hash !== 'string') return null;
  const trimmed = hash.replace(/^#/, '').trim();
  if (!trimmed) return null;

  let params;
  try {
    params = new URLSearchParams(trimmed);
  } catch {
    return null;
  }

  const mixRaw = params.get('mix');
  if (!mixRaw) return null;

  const staged = [];
  for (const token of mixRaw.split(',')) {
    const part = token.trim();
    if (!part) continue;
    const [rawSym, rawMoles] = part.split(':');
    const symbol = String(rawSym || '').trim();
    if (!TENSOR_BY_SYMBOL[symbol]) continue;
    const moles = rawMoles === undefined || rawMoles === '' ? 1 : Number(rawMoles);
    if (!Number.isFinite(moles) || moles <= 0) continue;
    staged.push([symbol, cleanMoles(moles)]);
  }

  if (!staged.length) return null;

  const parseOptionalNumber = (key) => {
    const raw = params.get(key);
    if (raw === null || raw.trim() === '') return NaN;
    return Number(raw);
  };
  const tRaw = parseOptionalNumber('T');
  const pRaw = parseOptionalNumber('P');
  const scRaw = parseOptionalNumber('sc');

  return {
    staged,
    T: Number.isFinite(tRaw) ? clamp(tRaw, 1, 6000) : 298,
    logP: Number.isFinite(pRaw) ? clamp(pRaw, -6, 6) : 0,
    supercell: Number.isFinite(scRaw) ? Math.round(clamp(scRaw, 1, 4)) : 2,
  };
}

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    return null;
  }
  return null;
}

/**
 * Load recent reaction runs from localStorage (newest first).
 * @returns {Array<{ key: string, mix: string, label: string, T: number, logP: number, supercell: number, ts: number }>}
 */
export function loadRecentRuns() {
  const storage = getStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.mix === 'string' && item.mix.length > 0)
      .slice(0, MAX_RECENT_RUNS);
  } catch {
    return [];
  }
}

/**
 * Save a run into the localStorage ring buffer (max 6 unique runs, newest first).
 * Accepts `{ mix, staged, T, logP, supercell, label }`.
 *
 * @param {object} run
 * @returns {Array<object>}
 */
export function saveRecentRun(run) {
  const storage = getStorage();
  if (!run || typeof run !== 'object') return loadRecentRuns();

  const mix = typeof run.mix === 'string' && run.mix.trim()
    ? run.mix.trim()
    : normalizeStagedList(run.staged).map(([s, m]) => `${s}:${m}`).join(',');

  if (!mix) return loadRecentRuns();

  const T = Math.round(clamp(Number(run.T) || 298, 1, 6000));
  const logP = cleanNum(clamp(Number(run.logP) || 0, -6, 6), 3);
  const supercell = Math.round(clamp(Number(run.supercell) || 2, 1, 4));
  const label = String(run.label || mix).trim() || mix;
  const key = `${mix}|${T}|${logP}|${supercell}`;

  const entry = {
    key,
    mix,
    label,
    T,
    logP,
    supercell,
    ts: Date.now(),
  };

  const existing = loadRecentRuns().filter((item) => item.key !== key);
  const next = [entry, ...existing].slice(0, MAX_RECENT_RUNS);

  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* quota or private mode — fail silently */
    }
  }
  return next;
}
