// app.js
// ============================================================================
// Instrument controller.
//
//   • renders the 118-element periodic table from the immutable tensor set
//   • element inspection modal (Bohr shells + elemental state)
//   • mole-aware reaction crucible with T / P / supercell controls
//   • runs the first-principles reactor in a module worker (with a synchronous
//     fallback), then renders thermodynamics, bonding, geometry and telemetry
//   • drives the Three.js viewport for molecules and crystal supercells
// ============================================================================

import { ELEMENTS_TENSOR, TENSOR_BY_SYMBOL } from '../data/elements_tensor.js';
import { deriveTensor } from './engine/physics/electronicConfig.js';
import { phaseAt } from './engine/physics/quantumNuance.js';
import { react, previewCandidateGeometry } from './engine/reactor.js';
import { auditReactionResult } from './engine/verify/invariants.js';
import { sweepEllingham } from './engine/thermodynamics/ellingham.js';
import { parseMixInput } from './ui/mixParser.js';
import {
  geometryToXYZ, resultToJSON, downloadText, downloadCanvasPNG,
} from './ui/exportUtils.js';
import { renderEllinghamSVG } from './ui/ellinghamChart.js';
import { EXPLAINER_STORIES } from './ui/stories.js';
import {
  encodeShareHash, decodeShareHash, loadRecentRuns, saveRecentRun,
} from './ui/urlState.js';
import { Visualizer3D } from './molecule3d.js';
import { LivingField } from '../design-os/living-field.js';
import {
  scrambleText, asciiBar, brailleSparkline, playTick,
} from '../design-os/kinetic-primitives.js';

let livingField = null;
let foleyEnabled = false;
let stateResetTimer = null;
let solveTimer = null;
let liveDebounceTimer = null;
let copyFeedbackTimer = null;
let lastFocusedBeforeModal = null;
let lastPhaseLabel = '';
let moodIndex = 0;
let fieldIndex = 0;
let searchPulseTimer = null;

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

function readPreference(key) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function writePreference(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* storage can be unavailable */ }
}

function setKmState(nextState, revertMs = 0) {
  if (stateResetTimer) {
    clearTimeout(stateResetTimer);
    stateResetTimer = null;
  }
  livingField?.setState(nextState);
  document.body.dataset.kmState = nextState;
  const probe = document.getElementById('hero-probe');
  if (probe) probe.setAttribute('data-state', nextState);
  const probeLabel = document.getElementById('probe-state');
  if (probeLabel) probeLabel.textContent = nextState.toUpperCase();
  if (revertMs > 0) {
    stateResetTimer = setTimeout(() => setKmState('idle'), revertMs);
  }
}

function triggerFoley(type = 'click') {
  if (foleyEnabled) playTick(type);
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

const fmt = (value, digits = 1) => {
  if (value == null || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  if (abs !== 0 && (abs >= 1e5 || abs < 1e-3)) return value.toExponential(2);
  return Number(value).toFixed(digits).replace(/\.0$/, '');
};

const fmtSci = (value) => {
  if (value == null || Number.isNaN(value)) return '—';
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  if (abs >= 1e5 || abs < 1e-2) return value.toExponential(2);
  return fmt(value, abs < 1 ? 4 : 2);
};

const titleCase = (s) => String(s || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const PHASE_LABEL = { solid: 'Solid', liquid: 'Liquid', gas: 'Gas', aqueous: 'Aqueous' };

// ---------------------------------------------------------------------------
// Application state
// ---------------------------------------------------------------------------
const state = {
  T: 298,
  logP: 0,
  supercell: 2,
  staged: new Map(), // symbol -> moles
  selected: null,
  search: '',
  category: 'all',
  busy: false,
  pendingCompute: false,
  lastResult: null,
  requestId: 0,
  workerReady: false,
  modalTab: 'bohr',
  // New interactive UX state
  live: true,
  tableMode: 'inspect', // 'inspect' | 'stage'
  undoStack: [],
  activeStoryId: null,
  selectedCandidateIdx: null,
  previewCandidate: null,
  previewGeometry: null,
  lastEllingham: null,
  lastEllinghamKey: '',
  lastInput: null,
};

const derivedCache = new Map();
function derived(symbol) {
  if (!derivedCache.has(symbol)) derivedCache.set(symbol, deriveTensor(TENSOR_BY_SYMBOL[symbol]));
  return derivedCache.get(symbol);
}

const visualizers = { element: null, reaction: null };

// ---------------------------------------------------------------------------
// Risograph Press mood & field registry
// ---------------------------------------------------------------------------
const MOODS = ['riso-day', 'riso-indigo'];
const MOOD_LABELS = { 'riso-day': 'DAY', 'riso-indigo': 'INDIGO' };
const FIELDS = [
  ['quantumWavefield', 'ORBITAL'],
  ['lattice', 'LATTICE'],
  ['orbital', 'RINGS'],
];

let activeMood = document.documentElement.dataset.mood || 'riso-day';
let activeField = 'quantumWavefield';

function applyMood(mood, { announce = true } = {}) {
  activeMood = MOODS.includes(mood) ? mood : 'riso-day';
  moodIndex = MOODS.indexOf(activeMood);
  document.documentElement.setAttribute('data-mood', activeMood);
  writePreference('km-mood', activeMood);
  const label = `PRESS: ${MOOD_LABELS[activeMood] || 'DAY'}`;
  if (announce) scrambleText($('#mood-text'), label);
  else setText('#mood-text', label);
  $('#mood-pill')?.setAttribute('title', `Switch Risograph print edition; currently ${activeMood}`);
}

function applyField([behavior, label], { announce = true } = {}) {
  activeField = behavior;
  fieldIndex = FIELDS.findIndex(([id]) => id === behavior);
  livingField?.setBehavior(behavior);
  writePreference('km-field', behavior);
  const text = `FIELD: ${label}`;
  if (announce) scrambleText($('#field-text'), text);
  else setText('#field-text', text);
  $('#field-pill')?.setAttribute('title', `Cycle living field; currently ${label.toLowerCase()}`);
}

// ---------------------------------------------------------------------------
// Worker plumbing
// ---------------------------------------------------------------------------
let worker = null;
let workerFailedToLoad = false;
let workerSucceededOnce = false;
let pending = new Map();

function terminateWorker(reason = 'Worker terminated') {
  if (worker) {
    try { worker.terminate(); } catch { /* ignore */ }
    worker = null;
  }
  state.workerReady = false;
  if (pending.size) {
    const err = Object.assign(new Error(reason), { isWorkerFailure: true });
    for (const [, job] of pending) job.reject(err);
    pending.clear();
  }
}

function startWorker() {
  if (workerFailedToLoad) return;
  try {
    worker = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (event) => {
      workerSucceededOnce = true;
      const { id, ok, result, error, stack } = event.data || {};
      const job = pending.get(id);
      if (!job) return;
      pending.delete(id);
      if (ok) job.resolve(result);
      else job.reject(Object.assign(new Error(error || 'Reactor failed'), { stack }));
    };
    worker.onerror = () => {
      // A worker that cannot load (e.g. file:// preview) falls back silently.
      if (!workerSucceededOnce) workerFailedToLoad = true;
      terminateWorker('Worker unavailable');
      setEngineStatus();
    };
    state.workerReady = true;
  } catch {
    workerFailedToLoad = true;
    terminateWorker();
  }
  setEngineStatus();
}

function runReaction(input) {
  const id = ++state.requestId;
  if (!worker && !workerFailedToLoad) startWorker();
  if (worker) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!pending.has(id)) return;
        pending.delete(id);
        terminateWorker('Reactor timed out');
        setEngineStatus();
        reject(Object.assign(new Error('Reactor timed out'), { isWorkerFailure: true }));
      }, 12000);
      pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      worker.postMessage({ id, input });
    }).catch((err) => {
      // Fall back to the main thread only on worker timeout/crash; rethrow normal engine errors.
      if (!err?.isWorkerFailure) throw err;
      terminateWorker(err.message || 'Worker unavailable');
      setEngineStatus();
      return react(input);
    });
  }
  return Promise.resolve().then(() => react(input));
}

function setEngineStatus(text) {
  const el = $('#engine-status');
  if (!el) return;
  el.textContent = text || `Engine ready · 118 element tensors · ${state.workerReady ? 'worker online' : 'synchronous fallback'}`;
}

// ---------------------------------------------------------------------------
// Periodic table
// ---------------------------------------------------------------------------
const MAIN_TABLE = ELEMENTS_TENSOR.filter((el) => el.category !== 'lanthanide' && el.category !== 'actinide');
const LANTHANIDES = ELEMENTS_TENSOR.filter((el) => el.category === 'lanthanide');
const ACTINIDES = ELEMENTS_TENSOR.filter((el) => el.category === 'actinide');

function elementCellHTML(el, placed = true) {
  const phase = el.stpPhase || 'solid';
  const position = placed ? ` style="grid-column:${el.group};grid-row:${el.period}"` : '';
  return `
    <button class="element-cell ${esc(el.category)}" data-symbol="${esc(el.symbol)}"${position} aria-label="${el.Z} ${esc(el.symbol)} ${esc(el.name)} ${fmt(el.mass, 3)} u">
      <span class="cell-header">
        <span class="atomic-num">${el.Z}</span>
        <span class="state-dot ${esc(phase)}"></span>
      </span>
      <span class="symbol">${esc(el.symbol)}</span>
      <span class="name">${esc(el.name)}</span>
      <span class="mass">${fmt(el.mass, 3)}</span>
    </button>`;
}

function buildPeriodicTable() {
  const grid = $('#periodic-grid');
  if (!grid) return;
  grid.innerHTML = MAIN_TABLE.map(elementCellHTML).join('') + `
    <button class="element-cell placeholder-cell" data-placeholder="lanthanide" style="grid-column:3;grid-row:6">
      <span class="symbol">57–71</span><span class="name">La–Lu</span>
    </button>
    <button class="element-cell placeholder-cell" data-placeholder="actinide" style="grid-column:3;grid-row:7">
      <span class="symbol">89–103</span><span class="name">Ac–Lr</span>
    </button>`;

  $('#lanthanides-grid').innerHTML = LANTHANIDES.map((el) => elementCellHTML(el, false)).join('');
  $('#actinides-grid').innerHTML = ACTINIDES.map((el) => elementCellHTML(el, false)).join('');

  document.addEventListener('click', (event) => {
    const cell = event.target.closest('.element-cell');
    if (!cell) return;
    if (cell.dataset.placeholder) {
      const target = cell.dataset.placeholder === 'lanthanide' ? $('#lanthanides-grid') : $('#actinides-grid');
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (!cell.dataset.symbol) return;
    if (state.tableMode === 'stage') {
      toggleStageFromTable(cell.dataset.symbol);
    } else {
      openModal(cell.dataset.symbol);
    }
  });
}

function toggleStageFromTable(symbol) {
  if (!TENSOR_BY_SYMBOL[symbol]) return;
  saveUndoSnapshot();
  if (state.staged.has(symbol)) {
    state.staged.delete(symbol);
  } else {
    state.staged.set(symbol, 1);
  }
  triggerFoley('click');
  renderCrucible();
  applyFilter();
  pulseStageButton();
  if (state.staged.size === 0) {
    state.activeStoryId = null;
    renderStoriesActiveState();
    $('#reaction-result-card')?.classList.add('hidden');
  } else if (state.live) {
    scheduleLiveCompute(160);
  }
}

function setTableMode(mode) {
  state.tableMode = mode === 'stage' ? 'stage' : 'inspect';
  const stage = $('#periodic-system');
  if (stage) stage.dataset.tapMode = state.tableMode;
  $$('#table-mode-toggle .mode-toggle-btn').forEach((btn) => {
    const active = btn.dataset.mode === state.tableMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  const hint = $('#table-mode-hint');
  if (hint) {
    hint.textContent = state.tableMode === 'stage'
      ? 'Tap an element to stage or unstage it directly in the Reaction Crucible'
      : 'Tap an element to inspect atomic shell & tensor data';
  }
}

function applyFilter() {
  const q = state.search.trim().toLowerCase();
  const cat = state.category;
  let visible = 0;
  for (const cell of $$('.element-cell[data-symbol]')) {
    const el = TENSOR_BY_SYMBOL[cell.dataset.symbol];
    if (!el) continue;
    const matchesQuery = !q
      || el.name.toLowerCase().includes(q)
      || el.symbol.toLowerCase() === q
      || el.symbol.toLowerCase().startsWith(q)
      || String(el.Z) === q;
    const matchesCat = cat === 'all' || el.category === cat;
    const matches = matchesQuery && matchesCat;
    if (matches) visible += 1;
    cell.classList.toggle('dimmed', !matches);
    cell.classList.toggle('staged', state.staged.has(el.symbol));

    // Whole-environment statefulness: thermal regime repaints the state dots.
    const phase = phaseAt(el, state.T);
    const dot = cell.querySelector('.state-dot');
    if (dot) {
      dot.className = `state-dot ${phase}`;
      dot.title = `${PHASE_LABEL[phase] || phase} at ${Math.round(state.T)} K`;
    }
  }
  for (const cell of $$('.placeholder-cell')) {
    cell.classList.toggle('dimmed', !!q || cat !== 'all');
  }

  const empty = $('#search-empty');
  if (empty) {
    const show = !!q && visible === 0;
    empty.classList.toggle('hidden', !show);
    if (show) {
      empty.textContent = `NO TENSORS MATCH "${state.search.toUpperCase()}" // [ ESC ] CLEAR QUERY`;
    }
  }
}

// ---------------------------------------------------------------------------
// Element inspector
// ---------------------------------------------------------------------------
function openModal(symbol) {
  const tensor = TENSOR_BY_SYMBOL[symbol];
  if (!tensor) return;
  lastFocusedBeforeModal = document.activeElement;
  state.selected = symbol;
  const t = derived(symbol);
  const phase = phaseAt(tensor, state.T);

  $('#modal-symbol').textContent = tensor.symbol;
  $('#modal-symbol').style.color = tensor.color || 'var(--accent-primary)';
  scrambleText($('#modal-name'), tensor.name, { duration: 200 });
  triggerFoley('click');
  $('#modal-number').textContent = `Z = ${tensor.Z}`;
  $('#modal-category-badge').textContent = titleCase(tensor.category);
  $('#modal-state-badge').textContent = `${PHASE_LABEL[phase] || phase} at ${Math.round(state.T)} K`;
  $('#modal-mass').textContent = `${fmt(tensor.mass, 4)} u`;
  $('#modal-summary').textContent = tensor.summary || '';

  const ie = tensor.ionizationEnergies || [];
  const radii = tensor.radii || {};
  const props = [
    ['Group · Period · Block', `${tensor.group} · ${tensor.period} · ${tensor.block}`],
    ['Electron configuration', tensor.electronConfigString || t.configuration],
    ['Shell occupancy', (tensor.shells || []).join(' · ')],
    ['Valence electrons', `${t.valenceElectrons} (VEC ${t.vec})`],
    ['Slater Z<sub>eff</sub>', fmt(t.zEff, 2)],
    ['Pauling electronegativity', tensor.chiPauling == null ? '—' : fmt(tensor.chiPauling, 2)],
    ['Allen electronegativity', fmt(tensor.chiAllen, 3)],
    ['First ionization energy', ie[1] ? `${fmt(ie[1], 1)} kJ/mol` : '—'],
    ['Second ionization energy', ie[2] ? `${fmt(ie[2], 1)} kJ/mol` : '—'],
    ['Electron affinity', `${fmt(tensor.electronAffinity, 1)} kJ/mol`],
    ['Atomization enthalpy', `${fmt(tensor.atomizationEnthalpy, 1)} kJ/mol`],
    ['Covalent radius', `${fmt(radii.covalentSingle, 2)} Å`],
    ['Metallic radius', `${fmt(radii.metallic, 2)} Å`],
    ['van der Waals radius', `${fmt(radii.vdw, 2)} Å`],
    ['Oxidation states', (tensor.allowedOxStates || []).join(', ') || '—'],
    ['Melting point', tensor.meltingPointK ? `${fmt(tensor.meltingPointK, 1)} K` : '—'],
    ['Boiling point', tensor.boilingPointK ? `${fmt(tensor.boilingPointK, 1)} K` : '—'],
    ['Density', tensor.density != null ? `${fmtSci(tensor.density)} g/cm³` : '—'],
    ['Standard entropy S°', tensor.standardEntropy ? `${fmt(tensor.standardEntropy, 1)} J/mol·K` : '—'],
    ['Native lattice', titleCase(tensor.nativeLattice || '—')],
    ['Elemental form', tensor.allotropeForm || '—'],
  ];

  $('#modal-properties-list').innerHTML = props.map(([label, value]) => `
    <div class="prop-item">
      <span class="prop-label">${label}</span>
      <span class="prop-val">${esc(value)}</span>
    </div>`).join('');

  $('#element-modal').classList.remove('hidden');
  document.body.classList.add('modal-open');
  setModalTab(state.modalTab, true);
  $('#close-modal-btn')?.focus({ preventScroll: true });
}

function closeModal() {
  $('#element-modal').classList.add('hidden');
  document.body.classList.remove('modal-open');
  state.selected = null;
  if (lastFocusedBeforeModal?.isConnected) {
    lastFocusedBeforeModal.focus({ preventScroll: true });
  }
  lastFocusedBeforeModal = null;
}

function setModalTab(tab, force = false) {
  if (!state.selected) return;
  if (!force && state.modalTab === tab) return;
  state.modalTab = tab;
  $('#tab-bohr')?.classList.toggle('active', tab === 'bohr');
  $('#tab-allotrope')?.classList.toggle('active', tab === 'allotrope');

  const tensor = derived(state.selected);
  if (!visualizers.element) visualizers.element = new Visualizer3D('element-3d-canvas');

  if (tab === 'bohr') {
    visualizers.element.renderBohrAtom(tensor);
    return;
  }

  // Elemental state: ask the reactor for the standard-state allotrope.
  try {
    const result = react({ elements: [{ symbol: state.selected, moles: 1 }], T: state.T, supercell: state.supercell });
    const geometry = result.primary?.geometry;
    if (geometry?.atoms?.length) visualizers.element.renderGeometry(geometry);
    else visualizers.element.renderBohrAtom(tensor);
  } catch {
    visualizers.element.renderBohrAtom(tensor);
  }
}

// ---------------------------------------------------------------------------
// Crucible
// ---------------------------------------------------------------------------
const MAX_UNDO_STACK = 10;

function saveUndoSnapshot() {
  state.undoStack.push({
    staged: [...state.staged.entries()],
    T: state.T,
    logP: state.logP,
    supercell: state.supercell,
  });
  if (state.undoStack.length > MAX_UNDO_STACK) state.undoStack.shift();
  updateUndoButton();
}

function updateUndoButton() {
  const btn = $('#undo-crucible-btn');
  if (!btn) return;
  btn.classList.toggle('hidden', state.undoStack.length === 0);
}

function undoCrucible() {
  if (!state.undoStack.length) return;
  const snap = state.undoStack.pop();
  state.staged.clear();
  for (const [symbol, moles] of snap.staged) {
    if (TENSOR_BY_SYMBOL[symbol]) state.staged.set(symbol, moles);
  }
  state.T = snap.T;
  state.logP = snap.logP;
  state.supercell = snap.supercell;
  syncConditionInputs();
  renderCrucible();
  applyFilter();
  updateConditionReadout();
  updateUndoButton();
  triggerFoley('click');
  if (state.staged.size > 0) compute();
  else {
    state.activeStoryId = null;
    renderStoriesActiveState();
    $('#reaction-result-card')?.classList.add('hidden');
  }
}

function syncConditionInputs() {
  const tSlider = $('#temp-slider');
  if (tSlider) tSlider.value = String(Math.round(state.T));
  const pSlider = $('#pressure-slider');
  if (pSlider) pSlider.value = String(state.logP);
  const scSelect = $('#supercell-select');
  if (scSelect) scSelect.value = String(state.supercell);
}

function addElement(symbol, moles = 1) {
  if (!TENSOR_BY_SYMBOL[symbol]) return;
  if (!state.staged.has(symbol)) {
    saveUndoSnapshot();
    state.staged.set(symbol, moles);
  }
  renderCrucible();
  applyFilter();
  pulseStageButton();
}

function removeElement(symbol) {
  saveUndoSnapshot();
  state.staged.delete(symbol);
  if (state.staged.size === 0) {
    state.activeStoryId = null;
    renderStoriesActiveState();
    $('#reaction-result-card')?.classList.add('hidden');
  }
  renderCrucible();
  applyFilter();
}

function clearCrucible() {
  if (state.staged.size > 0) saveUndoSnapshot();
  state.staged.clear();
  state.activeStoryId = null;
  renderStoriesActiveState();
  renderCrucible();
  applyFilter();
  $('#reaction-result-card')?.classList.add('hidden');
}

function renderCrucible() {
  const list = $('#crucible-elements-list');
  if (!list) return;
  const count = state.staged.size;
  $('#crucible-count-label').textContent = `(${count} element${count === 1 ? '' : 's'} staged)`;

  if (!count) {
    list.innerHTML = `
      <div class="crucible-empty-state">
        <svg class="crucible-empty-svg" viewBox="0 0 120 60" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <ellipse cx="44" cy="14" rx="8" ry="4.5" fill="var(--ink-primary)" opacity="0.7"/>
          <ellipse cx="44" cy="11.5" rx="8" ry="4.5" fill="var(--accent-primary)" stroke="var(--ink-primary)" stroke-width="1.2"/>
          <ellipse cx="74" cy="18" rx="7" ry="4" fill="var(--ink-primary)" opacity="0.7"/>
          <ellipse cx="74" cy="15.5" rx="7" ry="4" fill="var(--accent-mauve)" stroke="var(--ink-primary)" stroke-width="1.2"/>
          <ellipse cx="59" cy="27" rx="9" ry="5" fill="var(--ink-primary)" opacity="0.75"/>
          <ellipse cx="59" cy="24" rx="9" ry="5" fill="var(--surface-elevated)" stroke="var(--ink-primary)" stroke-width="1.2"/>
          <path d="M22 38 C32 54, 88 54, 98 38" fill="none" stroke="var(--ink-primary)" stroke-width="1.8" stroke-linecap="round"/>
          <line x1="20" y1="38" x2="100" y2="38" stroke="var(--ink-primary)" stroke-width="1.4" stroke-dasharray="3 3" opacity="0.5"/>
        </svg>
        <p class="crucible-empty-prompt">NO ELEMENTS STAGED — SELECT FROM THE PERIODIC SYSTEM</p>
        <p class="crucible-empty-hint">or load a reference composition above</p>
      </div>`;
    return;
  }

  list.innerHTML = [...state.staged.entries()].map(([symbol, moles]) => {
    const t = TENSOR_BY_SYMBOL[symbol];
    return `
      <div class="crucible-element-chip" data-symbol="${esc(symbol)}" style="--chip-color:${esc(t.color || '#38bdf8')}">
        <span class="chip-symbol">${esc(symbol)}</span>
        <span class="chip-meta">
          <span class="chip-name">${esc(t.name)}</span>
          <span class="chip-z mono">Z ${t.Z} · ${titleCase(t.category)}</span>
        </span>
        <span class="chip-moles-field">
          <input class="chip-moles" type="number" min="0.01" step="0.1" value="${moles}" aria-label="Moles of ${esc(t.name)}" data-moles="${esc(symbol)}">
          <span class="chip-unit">mol</span>
        </span>
        <button class="chip-remove" data-remove="${esc(symbol)}" aria-label="Remove ${esc(t.name)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>`;
  }).join('');
}

function bindCrucibleEvents() {
  const list = $('#crucible-elements-list');
  list.addEventListener('input', (event) => {
    const input = event.target.closest('[data-moles]');
    if (!input) return;
    const symbol = input.dataset.moles;
    const value = Math.max(0.01, Number(input.value) || 0.01);
    state.staged.set(symbol, value);
    if (state.activeStoryId) {
      state.activeStoryId = null;
      renderStoriesActiveState();
    }
    updateConditionReadout();
    if (state.live && state.staged.size > 0) scheduleLiveCompute(200);
  });
  list.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-remove]');
    if (btn) removeElement(btn.dataset.remove);
  });
  $('#clear-crucible-btn')?.addEventListener('click', clearCrucible);
  $('#undo-crucible-btn')?.addEventListener('click', undoCrucible);

  // Live auto-compute toggle
  $('#live-toggle-btn')?.addEventListener('click', () => {
    state.live = !state.live;
    writePreference('km-live', state.live ? 'on' : 'off');
    updateLiveToggleUI();
    triggerFoley('click');
  });

  // Shareable URL Copy Link
  $('#copy-link-btn')?.addEventListener('click', copyShareLink);

  // Direct formula / mix input
  const mixForm = $('#mix-form');
  const mixInput = $('#mix-input');
  const mixError = $('#mix-error');
  mixForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    const raw = mixInput?.value || '';
    const parsed = parseMixInput(raw);
    if (!parsed.ok) {
      if (mixError) {
        mixError.textContent = parsed.error || 'Invalid formula or mix.';
        mixError.classList.remove('hidden');
      }
      mixInput?.setAttribute('aria-invalid', 'true');
      triggerFoley('error');
      return;
    }
    if (mixError) {
      mixError.textContent = '';
      mixError.classList.add('hidden');
    }
    mixInput?.removeAttribute('aria-invalid');
    saveUndoSnapshot();
    state.staged.clear();
    for (const { symbol, moles } of parsed.entries) {
      state.staged.set(symbol, moles);
    }
    state.activeStoryId = null;
    renderStoriesActiveState();
    renderCrucible();
    applyFilter();
    updateConditionReadout();
    triggerFoley('confirm');
    compute();
  });

  // Recent runs click-to-restore
  $('#recent-runs-strip')?.addEventListener('click', (event) => {
    const pill = event.target.closest('.recent-pill');
    if (!pill) return;
    const mix = parseMix(pill.dataset.mix || '');
    if (!mix.length) return;
    saveUndoSnapshot();
    state.staged.clear();
    for (const [symbol, moles] of mix) state.staged.set(symbol, moles);
    state.T = Number(pill.dataset.temp) || 298;
    state.logP = Number(pill.dataset.logp) || 0;
    state.supercell = Number(pill.dataset.sc) || 2;
    state.activeStoryId = null;
    renderStoriesActiveState();
    syncConditionInputs();
    renderCrucible();
    applyFilter();
    updateConditionReadout();
    triggerFoley('click');
    compute();
  });
}

function updateLiveToggleUI() {
  const btn = $('#live-toggle-btn');
  const txt = $('#live-toggle-text');
  if (btn) {
    btn.classList.toggle('active', state.live);
    btn.setAttribute('aria-pressed', String(state.live));
  }
  if (txt) txt.textContent = state.live ? 'LIVE: ON' : 'LIVE: OFF';
}

function scheduleLiveCompute(delayMs = 140) {
  if (liveDebounceTimer) clearTimeout(liveDebounceTimer);
  liveDebounceTimer = setTimeout(() => {
    liveDebounceTimer = null;
    if (!state.live || state.staged.size === 0) return;
    if (state.busy) {
      state.pendingCompute = true;
      return;
    }
    compute();
  }, delayMs);
}

async function copyShareLink() {
  const hash = encodeShareHash({
    staged: state.staged,
    T: state.T,
    logP: state.logP,
    supercell: state.supercell,
  });
  try {
    window.history.replaceState(null, '', hash);
  } catch { /* ignore in sandboxed frames */ }
  const fullUrl = `${window.location.href.split('#')[0]}${hash}`;
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(fullUrl);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    try {
      const ta = document.createElement('textarea');
      ta.value = fullUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      copied = document.execCommand('copy');
      ta.remove();
    } catch {
      copied = false;
    }
  }
  const btn = $('#copy-link-btn');
  if (btn) {
    if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
    btn.textContent = copied ? 'Copied!' : 'URL Updated';
    btn.classList.add('copied');
    copyFeedbackTimer = setTimeout(() => {
      btn.textContent = 'Copy Link';
      btn.classList.remove('copied');
    }, 1600);
  }
  triggerFoley('confirm');
}

function renderRecentRuns(runs = loadRecentRuns()) {
  const bar = $('#recent-runs-bar');
  const strip = $('#recent-runs-strip');
  if (!bar || !strip) return;
  if (!runs.length) {
    bar.classList.add('hidden');
    strip.innerHTML = '';
    return;
  }
  bar.classList.remove('hidden');
  strip.innerHTML = runs.map((run) => {
    const pText = Math.pow(10, run.logP || 0);
    const title = `${run.mix} · ${Math.round(run.T)} K · ${fmtSci(pText)} bar`;
    return `<button type="button" class="recent-pill" data-mix="${esc(run.mix)}" data-temp="${esc(run.T)}" data-logp="${esc(run.logP)}" data-sc="${esc(run.supercell || 2)}" title="${esc(title)}">${esc(run.label)} · ${Math.round(run.T)} K</button>`;
  }).join('');
}

function pulseStageButton() {
  const btn = $('#synthesize-btn');
  if (!btn) return;
  btn.classList.remove('pulse');
  void btn.offsetWidth;
  btn.classList.add('pulse');
}

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------
function updateConditionReadout({ animate = false } = {}) {
  const P = Math.pow(10, state.logP);
  const thermalRatio = Math.max(0, Math.min(1, (state.T - 1) / 5999));
  const readout = $('#condition-readout');
  if (readout) readout.textContent = `${Math.round(state.T)} K · ${fmtSci(P)} bar`;
  const pressureDisplay = $('#pressure-display');
  if (pressureDisplay) pressureDisplay.textContent = `${fmtSci(P)} bar`;
  const tempDisplay = $('#temp-display');
  if (tempDisplay) {
    const primary = tempDisplay.querySelector('span') || tempDisplay;
    primary.textContent = `${Math.round(state.T)} K · ${fmt(state.T - 273.15, 1)} °C`;
  }
  const ascii = $('#thermal-ascii');
  if (ascii) ascii.textContent = `[${asciiBar(thermalRatio, 14)}]`;

  const slider = $('#temp-slider');
  if (slider) slider.setAttribute('aria-valuetext', `${Math.round(state.T)} kelvin`);

  // The living substrate responds to the thermal regime.
  if (livingField) livingField.intensity = 0.85 + thermalRatio * 0.55;

  const phaseBadge = $('#thermal-phase-indicator');
  if (phaseBadge) {
    const label = state.T < 200 ? 'CRYOGENIC'
      : state.T < 373 ? 'STANDARD AMBIENT'
      : state.T < 1000 ? 'INCANDESCENT'
      : state.T < 3000 ? 'HIGH-TEMPERATURE'
      : 'STELLAR REGIME';
    if (label !== lastPhaseLabel) {
      lastPhaseLabel = label;
      if (animate && !reducedMotion()) scrambleText(phaseBadge, label, { duration: 160 });
      else phaseBadge.textContent = label;
    }
  }
}

// ---------------------------------------------------------------------------
// Compute + render
// ---------------------------------------------------------------------------
function startSolving() {
  const btn = $('#synthesize-btn');
  if (!btn) return;
  const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  let frame = 0;
  const paint = () => {
    btn.textContent = `[ ${frames[frame++ % frames.length]} SOLVING SIMPLEX ]`;
  };
  btn.classList.add('loading');
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  if (solveTimer) clearInterval(solveTimer);
  if (reducedMotion()) {
    btn.textContent = '[ ⠿ SOLVING SIMPLEX ]';
    return;
  }
  paint();
  solveTimer = setInterval(paint, 90);
}

function stopSolving() {
  if (solveTimer) {
    clearInterval(solveTimer);
    solveTimer = null;
  }
  const btn = $('#synthesize-btn');
  if (!btn) return;
  btn.textContent = '[ COMPUTE REACTION ]';
  btn.classList.remove('loading');
  btn.disabled = false;
  btn.removeAttribute('aria-busy');
}

async function compute() {
  if (state.busy) return;
  if (!state.staged.size) {
    showStatus('Stage at least one element before computing.', 'warn');
    setKmState('error', 1200);
    triggerFoley('error');
    return;
  }
  state.busy = true;
  setKmState('thinking');
  triggerFoley('click');
  startSolving();

  const input = {
    elements: [...state.staged.entries()].map(([symbol, moles]) => ({ symbol, moles })),
    T: state.T,
    P: Math.pow(10, state.logP),
    supercell: state.supercell,
  };

  try {
    const result = await runReaction(input);
    state.lastResult = result;
    state.lastInput = input;
    state.selectedCandidateIdx = null;
    state.previewCandidate = null;
    state.previewGeometry = null;
    renderResult(result, input);
    const mixStr = input.elements.map((e) => `${e.symbol}:${e.moles}`).join(',');
    const label = result.primary?.formula || input.elements.map((e) => e.symbol).join('+');
    const updatedRuns = saveRecentRun({
      mix: mixStr,
      label,
      T: state.T,
      logP: state.logP,
      supercell: state.supercell,
    });
    renderRecentRuns(updatedRuns);
    setKmState('surge', 1400);
    triggerFoley('confirm');
  } catch (error) {
    showStatus(`Reaction failed: ${error.message}`, 'error');
    setKmState('error', 1600);
    triggerFoley('error');
  } finally {
    state.busy = false;
    stopSolving();
    if (state.pendingCompute && state.live && state.staged.size > 0) {
      state.pendingCompute = false;
      compute();
    }
  }
}

function showStatus(message, tone = 'info') {
  const badge = $('#reaction-audit-badge');
  if (badge) badge.classList.add('hidden');
  const banner = $('#reaction-status');
  if (!banner) return;
  banner.className = `status-banner ${tone}`;
  banner.textContent = message;
  banner.classList.remove('hidden');
  $('#reaction-result-card')?.classList.remove('hidden');
}

function updateAuditBadge(input, result) {
  const badge = $('#reaction-audit-badge');
  if (!badge) return;
  try {
    const audit = auditReactionResult(input, result);
    badge.classList.remove('hidden', 'is-pass', 'is-fail');
    if (audit.ok) {
      badge.classList.add('is-pass');
      badge.textContent = `INVARIANTS OK · ${audit.passed}/${audit.passed}`;
      badge.title = `All ${audit.passed} Tier 1 physical invariants verified (atom conservation, geometry fidelity, charge neutrality, Second Law, numerical sanity).`;
    } else {
      badge.classList.add('is-fail');
      badge.textContent = `AUDIT FAIL · ${audit.failed} ISSUE${audit.failed === 1 ? '' : 'S'}`;
      badge.title = audit.issues.join(' | ');
    }
  } catch (err) {
    badge.classList.remove('hidden', 'is-pass');
    badge.classList.add('is-fail');
    badge.textContent = 'AUDIT ERROR';
    badge.title = err.message;
  }
}

function renderResult(result, input) {
  const card = $('#reaction-result-card');
  card.classList.remove('hidden');
  updateAuditBadge(input, result);

  const equationText = result.equationHTML || result.equation;
  if (result.inert) $('#reaction-equation').textContent = equationText;
  else scrambleText($('#reaction-equation'), equationText, { duration: 380 });
  $('#reaction-equation-note').textContent = result.inert
    ? 'No product survives the Gibbs minimisation at this state; reactants remain as elements.'
    : `${result.products.length} product species · ${result.candidates.length} candidate species evaluated`;

  const th = result.thermodynamics;
  const primary = result.primary;

  // Status banner
  const status = $('#reaction-status');
  status.classList.remove('hidden');
  if (result.inert) {
    status.className = 'status-banner inert';
    status.textContent = 'Kinetically / thermodynamically inert: no accessible product at this temperature and pressure.';
  } else if (th.spontaneous) {
    status.className = 'status-banner success';
    status.textContent = `Spontaneous at ${Math.round(th.temperature)} K · ΔG = ${fmt(th.deltaG, 1)} kJ per stoichiometric unit · K ≈ ${fmtSci(th.equilibriumConstant)}`;
  } else {
    status.className = 'status-banner warn';
    status.textContent = `Not spontaneous at ${Math.round(th.temperature)} K · ΔG = ${fmt(th.deltaG, 1)} kJ · the reverse direction is favoured.`;
  }

  // Headline metrics
  const bondLabel = primary?.bonding
    ? `${primary.bonding.label}${primary.bonding.ionicCharacter != null ? ` · ${Math.round(primary.bonding.ionicCharacter)}% ionic` : ''}`
    : result.inert ? 'Inert' : '—';
  scrambleText($('#reaction-bond-badge'), bondLabel, { duration: 300 });
  scrambleText($('#reaction-delta-en'), primary?.bonding ? fmt(primary.bonding.deltaChi, 2) : '—', { duration: 280 });
  scrambleText($('#reaction-enthalpy'), `${fmt(th.deltaH, 1)} kJ`, { duration: 320 });
  scrambleText($('#reaction-gibbs'), `${fmt(th.deltaG, 1)} kJ`, { duration: 340 });
  setText('#reaction-geometry', primary?.geometry
    ? (primary.geometry.mode === 'crystal'
      ? titleCase(primary.geometry.lattice || 'crystal')
      : primary.geometry.shape || 'molecule')
    : '—');
  setText('#reaction-coordination', primary?.geometry?.coordination != null
    ? `${primary.geometry.coordination}`
    : primary?.geometry?.domains != null ? `${primary.geometry.domains} domains` : '—');

  // Narrative
  const title = primary
    ? `${primary.name || primary.formula}${primary.formula !== primary.name ? ` · ${primary.formula}` : ''}`
    : 'No product';
  setText('#reaction-title-heading', title);
  const descBits = [];
  if (primary) {
    descBits.push(`${titleCase(primary.kind)} species in the ${primary.phase} phase.`);
    if (primary.metastable) descBits.push('Metastable: kinetically trapped but thermally accessible at this temperature.');
    if (primary.estimated) descBits.push('Thermochemistry is estimated from first-principles bond / Born–Haber models.');
    if (primary.geometry?.description) descBits.push(primary.geometry.description);
  } else {
    descBits.push('The element inventory is preserved, but no compound lowers the Gibbs energy at this state.');
  }
  setText('#reaction-description', descBits.join(' '));

  // Mechanism
  const mech = [];
  if (primary?.bonding) {
    const b = primary.bonding;
    mech.push(`Bond polarity (van Arkel–Ketelaar): ${Math.round((b.ionic || 0) * 100)}% ionic character · ${Math.round((b.covalent || 0) * 100)}% covalent · ${Math.round((b.metallic || 0) * 100)}% metallic (Δχ = ${fmt(b.deltaChi, 2)}).`);
  }
  if (primary?.geometry?.mode === 'molecule') {
    mech.push(`${primary.geometry.domains} VSEPR domains with ${primary.geometry.lonePairs} lone pair${primary.geometry.lonePairs === 1 ? '' : 's'} on ${primary.geometry.centralAtom}; ${primary.geometry.hybridization} hybridisation, average angle ${fmt(primary.geometry.averageAngle, 1)}°.`);
  } else if (primary?.geometry?.mode === 'crystal') {
    mech.push(`${primary.geometry.description} Coordination number ${primary.geometry.coordination}, packing fraction ${fmt(primary.geometry.packingFraction, 2)}.`);
  }
  if (result.telemetry?.alloy) {
    const a = result.telemetry.alloy;
    const verdict = a.singlePhase ? 'single-phase solid solution' : 'multi-phase / limited solubility';
    mech.push(`Hume–Rothery solid-solution analysis: worst Δr = ${fmt((a.worstSizeMismatch || 0) * 100, 1)}%, Δχ = ${fmt(a.worstDeltaChi, 2)}, VEC = ${fmt(a.vec, 2)} → ${verdict}.`);
  }
  if (result.excluded?.length) {
    mech.push(`Kinetic exclusions: ${result.excluded.map((e) => `${e.formula} (Ea ${fmt(e.barrier?.Ea, 0)} kJ/mol, onset ${fmt(e.barrier?.thresholdT, 0)} K)`).join('; ')}.`);
  }
  setText('#reaction-mechanism', mech.join(' ') || 'No bonding mechanism: the staged inventory is already at its standard-state minimum.');

  // Thermodynamic state list
  $('#reaction-thermo').innerHTML = [
    ['Enthalpy ΔH', `${fmt(th.deltaH, 1)} kJ`],
    ['Entropy ΔS', `${fmt(th.deltaS, 2)} J/K`],
    ['Gibbs ΔG', `${fmt(th.deltaG, 1)} kJ`],
    ['Equilibrium K', fmtSci(th.equilibriumConstant)],
    ['Regime', titleCase(th.regime)],
    ['Temperature', `${Math.round(th.temperature)} K`],
    ['Pressure', `${fmtSci(th.pressure)} bar`],
    ['Compute time', `${fmt(result.computeMs, 1)} ms`],
  ].map(([k, v]) => `<div class="data-row"><span>${esc(k)}</span><span class="mono">${esc(v)}</span></div>`).join('');

  // Products
  $('#reaction-products').innerHTML = result.products.map((p) => `
    <div class="product-row ${p.leftover ? 'leftover' : ''}">
      <span class="product-formula">${esc(p.formula)}</span>
      <span class="product-meta">
        <span>${fmt(p.moles, 3)} mol</span>
        <span class="phase-chip ${esc(p.phase)}">${esc(PHASE_LABEL[p.phase] || p.phase)}</span>
        <span class="kind-chip">${esc(titleCase(p.kind))}</span>
        ${p.metastable ? '<span class="kind-chip meta">metastable</span>' : ''}
        ${p.estimated ? '<span class="kind-chip est">estimated</span>' : ''}
        ${p.leftover ? '<span class="kind-chip left">unreacted</span>' : ''}
      </span>
      <span class="product-g mono">${p.deltaG == null ? '—' : `${fmt(p.deltaG, 1)} kJ/mol`}</span>
    </div>`).join('') || '<div class="empty-note">No products formed.</div>';

  // Telemetry
  const t = result.telemetry || {};
  const telemetryItems = [
    ['Heaviest element', `${t.heaviest} (Z ${t.Z})`],
    ['Relativistic contraction', `${fmt((t.relativisticContraction || 0) * 100, 2)} %`],
    ['Optical edge', `${fmt(t.opticalEdge, 2)} eV`],
    ['Phase at T', titleCase(t.phaseAtT || '—')],
    ['Valence electrons', t.valence?.electrons ?? '—'],
    ['VEC', t.valence?.vec ?? '—'],
    ['Slater Z_eff', fmt(t.valence?.zEff, 2)],
    ['Ionic potential', fmt(t.ionicPotential, 2)],
    ['Polarizing power', fmt(t.polarizingPower, 2)],
    ['Inert-pair penalty', `${fmt(t.inertPair, 1)} kJ/mol`],
    ['Candidates evaluated', t.candidatesEvaluated ?? '—'],
    ['Kinetic exclusions', t.excludedByKinetics?.length ?? 0],
  ];
  $('#reaction-telemetry').innerHTML = telemetryItems.map(([k, v]) => `
    <div class="telemetry-cell">
      <span class="telemetry-label">${esc(k)}</span>
      <span class="telemetry-value mono">${esc(v)}</span>
    </div>`).join('');

  // Ellingham ΔG(T) stability sweep chart
  renderEllinghamPanel(input);

  // Candidates — character-native ΔG profile for the simplex basin (clickable to compare & preview).
  const candidates = result.candidates || [];
  const maxAbs = Math.max(1, ...candidates.map((c) => Math.abs(c.deltaG || 0)));
  const ranked = candidates.slice(0, 12);
  const spark = brailleSparkline(ranked.map((c) => c.deltaG || 0));
  $('#candidate-compare-banner')?.classList.add('hidden');
  $('#reaction-candidates').innerHTML = ranked.length
    ? `<div class="candidate-sparkline" title="Relative Gibbs energy of ranked candidates" aria-hidden="true">ΔG PROFILE ${spark}</div>`
      + ranked.map((c, i) => {
        const ratio = Math.min(1, Math.abs(c.deltaG || 0) / maxAbs);
        const negative = (c.deltaG || 0) < 0;
        const isWinner = primary && c.formula === primary.formula;
        return `
          <div class="candidate-row${isWinner ? ' is-winner' : ''}" data-candidate-index="${i}" role="button" tabindex="0" aria-pressed="false">
            <span class="candidate-rank">${String(i + 1).padStart(2, '0')}</span>
            <span class="candidate-formula">${esc(c.formula)}</span>
            <span class="candidate-kind">${esc(titleCase(c.kind))} · ${esc(PHASE_LABEL[c.phase] || c.phase)}</span>
            <span class="candidate-meter ${negative ? 'neg' : 'pos'}" aria-hidden="true">${asciiBar(ratio, 10)}</span>
            <span class="candidate-g mono">${c.deltaG == null ? '—' : `${fmt(c.deltaG, 1)} kJ`}</span>
            ${isWinner ? '<span class="kind-chip meta">winner</span>' : ''}
            ${c.estimated ? '<span class="kind-chip est">est</span>' : ''}
          </div>`;
      }).join('')
    : '<div class="empty-note">No compound candidates at this composition.</div>';

  $('#reaction-excluded').innerHTML = result.excluded?.length
    ? `<div class="excluded-head">Excluded by kinetic barrier</div>` + result.excluded.map((e) => `
      <div class="excluded-row"><span class="mono">${esc(e.formula)}</span><span>${esc(e.barrier?.reason || 'barrier')}</span></div>`).join('')
    : '';

  // 3D viewport — a WebGL failure must never invalidate the chemistry result.
  try {
    renderReactionViewport(result);
  } catch (error) {
    const caption = $('#reaction-viewport-caption');
    if (caption) caption.textContent = '3D VIEWPORT UNAVAILABLE';
    const pane = $('#reaction-3d-canvas');
    if (pane) pane.innerHTML = `<div class="viewport-fallback">WebGL context unavailable: ${esc(error.message)}. Thermodynamic and bonding results remain valid.</div>`;
  }
}

function renderEllinghamPanel(input) {
  const chart = $('#ellingham-chart');
  const crossoversEl = $('#ellingham-crossovers');
  const tempPill = $('#ellingham-temp-pill');
  if (!chart) return;
  if (tempPill) tempPill.textContent = `T = ${Math.round(state.T)} K`;

  const key = `${input.elements.map((e) => `${e.symbol}:${e.moles}`).join(',')}|${input.P.toExponential(2)}`;
  if (state.lastEllinghamKey !== key || !state.lastEllingham) {
    try {
      state.lastEllingham = sweepEllingham(
        { elements: input.elements, P: input.P },
        { tMin: 298, tMax: 3000, steps: 28 },
      );
      state.lastEllinghamKey = key;
    } catch (error) {
      state.lastEllingham = null;
      state.lastEllinghamKey = '';
      chart.innerHTML = `<div class="empty-note" style="padding:12px;">Ellingham sweep unavailable: ${esc(error.message)}</div>`;
      if (crossoversEl) crossoversEl.innerHTML = '';
      return;
    }
  }
  updateEllinghamChartSVG();
}

function updateEllinghamChartSVG() {
  const chart = $('#ellingham-chart');
  const crossoversEl = $('#ellingham-crossovers');
  const tempPill = $('#ellingham-temp-pill');
  if (tempPill) tempPill.textContent = `T = ${Math.round(state.T)} K`;
  if (!chart || !state.lastEllingham) return;
  chart.innerHTML = renderEllinghamSVG(state.lastEllingham, {
    currentT: state.T,
    width: 760,
    height: 280,
  });
  if (crossoversEl) {
    const bits = [];
    for (const c of (state.lastEllingham.crossovers || []).slice(0, 4)) {
      bits.push(`<span class="crossover-badge">${esc(c.a)} / ${esc(c.b)} cross @ ${Math.round(c.T)} K</span>`);
    }
    for (const z of (state.lastEllingham.zeroCrossings || []).slice(0, 3)) {
      bits.push(`<span class="crossover-badge">${esc(z.formula)} ΔG=0 @ ${Math.round(z.T)} K</span>`);
    }
    crossoversEl.innerHTML = bits.length
      ? bits.join('')
      : '<span class="empty-note">No curve crossovers detected between 298–3000 K.</span>';
  }
}

function buildCandidatePreviewGeometry(candidate) {
  const result = state.lastResult;
  if (!candidate) return null;
  const prod = result?.products?.find((p) => p.formula === candidate.formula && p.geometry?.atoms?.length);
  if (prod) return prod.geometry;
  return previewCandidateGeometry(candidate, state.supercell);
}

function compareCandidate(index) {
  const result = state.lastResult;
  const ranked = (result?.candidates || []).slice(0, 12);
  const candidate = ranked[index];
  if (!candidate) return;

  state.selectedCandidateIdx = index;
  $$('#reaction-candidates .candidate-row').forEach((row) => {
    const active = Number(row.dataset.candidateIndex) === index;
    row.classList.toggle('selected', active);
    row.setAttribute('aria-pressed', String(active));
  });

  const primary = result.primary;
  const reasons = [];
  if (primary && candidate.formula === primary.formula) {
    reasons.push(`<strong>${esc(candidate.formula)}</strong> is the thermodynamic winner at ${Math.round(state.T)} K (ΔG = ${fmt(candidate.deltaG, 1)} kJ/mol).`);
  } else {
    const diff = (candidate.deltaG != null && primary?.deltaG != null)
      ? candidate.deltaG - primary.deltaG
      : null;
    if (diff != null && diff > 0) {
      reasons.push(`<strong>${esc(candidate.formula)}</strong> lost to <strong>${esc(primary?.formula || 'winner')}</strong> by <strong>+${fmt(diff, 1)} kJ/mol</strong> in ΔG at ${Math.round(state.T)} K.`);
    } else if (diff != null && diff < 0) {
      reasons.push(`<strong>${esc(candidate.formula)}</strong> has ΔG = ${fmt(candidate.deltaG, 1)} kJ/mol (${fmt(diff, 1)} kJ/mol vs ${esc(primary?.formula || 'winner')}), but stoichiometry/conservation favored the winner mix.`);
    } else {
      reasons.push(`<strong>${esc(candidate.formula)}</strong> (${esc(titleCase(candidate.kind))}) was outranked during Gibbs minimisation at ${Math.round(state.T)} K.`);
    }
    const excludedMatch = (result.excluded || []).find((e) => e.formula === candidate.formula);
    if (excludedMatch?.barrier) {
      reasons.push(`Kinetic barrier: Ea = ${fmt(excludedMatch.barrier.Ea, 0)} kJ/mol (onset ~${fmt(excludedMatch.barrier.thresholdT, 0)} K).`);
    }
    if (candidate.phase && primary?.phase && candidate.phase !== primary.phase) {
      reasons.push(`Phase contrast: ${candidate.phase} vs winner's ${primary.phase}.`);
    }
  }

  const preview = buildCandidatePreviewGeometry(candidate);
  state.previewCandidate = candidate;
  state.previewGeometry = preview;
  if (preview?.atoms?.length && visualizers.reaction) {
    visualizers.reaction.renderGeometry(preview);
    const caption = $('#reaction-viewport-caption');
    if (caption) caption.textContent = `PREVIEW · ${candidate.formula} (${preview.mode === 'crystal' ? titleCase(preview.lattice || 'crystal') : (preview.shape || 'molecule')})`;
    const legend = $('#reaction-legend');
    if (legend) {
      const seen = new Map();
      for (const atom of preview.atoms) {
        if (!seen.has(atom.symbol)) seen.set(atom.symbol, atom.color);
      }
      legend.innerHTML = [...seen.entries()].map(([symbol, color]) => `
        <span class="legend-item"><span class="legend-dot" style="background:${esc(color)}"></span>${esc(symbol)}</span>`).join('');
    }
  } else {
    reasons.push('3D preview unavailable for this candidate geometry.');
  }

  const banner = $('#candidate-compare-banner');
  const text = $('#candidate-compare-text');
  if (text) text.innerHTML = reasons.join(' ');
  banner?.classList.remove('hidden');
  triggerFoley('click');
}

function resetToWinner() {
  state.selectedCandidateIdx = null;
  state.previewCandidate = null;
  state.previewGeometry = null;
  $$('#reaction-candidates .candidate-row').forEach((row) => {
    row.classList.remove('selected');
    row.setAttribute('aria-pressed', 'false');
  });
  $('#candidate-compare-banner')?.classList.add('hidden');
  if (state.lastResult) renderReactionViewport(state.lastResult);
  triggerFoley('click');
}

function setText(selector, text) {
  const el = $(selector);
  if (el) el.textContent = text;
}

function renderReactionViewport(result) {
  const pane = $('#reaction-3d-canvas');
  if (!pane) return;
  if (!visualizers.reaction) visualizers.reaction = new Visualizer3D('reaction-3d-canvas');

  const primary = result.primary;
  const geometry = primary?.geometry;
  const caption = $('#reaction-viewport-caption');
  const legend = $('#reaction-legend');

  if (geometry?.atoms?.length) {
    visualizers.reaction.renderGeometry(geometry);
    if (caption) {
      caption.textContent = geometry.mode === 'crystal'
        ? `CRYSTAL · ${titleCase(geometry.lattice)} · ${geometry.supercell}× supercell`
        : `MOLECULE · ${geometry.shape}`;
    }
    const seen = new Map();
    for (const atom of geometry.atoms) {
      if (!seen.has(atom.symbol)) seen.set(atom.symbol, atom.color);
    }
    if (legend) {
      legend.innerHTML = [...seen.entries()].map(([symbol, color]) => `
        <span class="legend-item"><span class="legend-dot" style="background:${esc(color)}"></span>${esc(symbol)}</span>`).join('');
    }
  } else {
    visualizers.reaction._clear?.();
    if (caption) caption.textContent = 'NO PRODUCT GEOMETRY';
    if (legend) legend.innerHTML = '';
  }
}

// ---------------------------------------------------------------------------
// Explainer stories
// ---------------------------------------------------------------------------
function renderStories() {
  const strip = $('#stories-strip');
  if (!strip) return;
  strip.innerHTML = EXPLAINER_STORIES.map((story) => {
    const P = Math.pow(10, story.logP || 0);
    const active = state.activeStoryId === story.id;
    return `
      <button type="button" class="story-card${active ? ' active' : ''}" data-story-id="${esc(story.id)}" aria-pressed="${String(active)}">
        <span class="story-tag">${esc(story.tag)}</span>
        <span class="story-title">${esc(story.title)}</span>
        <span class="story-summary">${esc(story.summary)}</span>
        <span class="story-meta">${Math.round(story.T)} K · ${fmtSci(P)} bar</span>
      </button>`;
  }).join('');
}

function renderStoriesActiveState() {
  $$('#stories-strip .story-card').forEach((card) => {
    const active = card.dataset.storyId === state.activeStoryId;
    card.classList.toggle('active', active);
    card.setAttribute('aria-pressed', String(active));
  });
  const takeaway = $('#story-takeaway');
  if (!takeaway) return;
  const activeStory = EXPLAINER_STORIES.find((s) => s.id === state.activeStoryId);
  if (!activeStory) {
    takeaway.classList.add('hidden');
    takeaway.innerHTML = '';
    return;
  }
  const compareBtn = activeStory.compareMix
    ? ` <button type="button" class="bench-pill story-compare-btn" id="story-compare-btn" data-compare-mix="${esc(activeStory.compareMix)}">Compare: ${esc(activeStory.compareMix)}</button>`
    : '';
  takeaway.innerHTML = `<strong>TAKEAWAY //</strong>${esc(activeStory.takeaway)}${compareBtn}`;
  takeaway.classList.remove('hidden');
}

function bindStories() {
  $('#stories-strip')?.addEventListener('click', (event) => {
    const card = event.target.closest('.story-card');
    if (!card) return;
    const story = EXPLAINER_STORIES.find((s) => s.id === card.dataset.storyId);
    if (!story) return;
    const parsed = parseMixInput(story.mix);
    if (!parsed.ok) return;
    saveUndoSnapshot();
    state.staged.clear();
    for (const { symbol, moles } of parsed.entries) state.staged.set(symbol, moles);
    state.T = story.T;
    state.logP = story.logP || 0;
    state.activeStoryId = story.id;
    syncConditionInputs();
    renderStoriesActiveState();
    renderCrucible();
    applyFilter();
    updateConditionReadout();
    triggerFoley('confirm');
    compute();
  });

  $('#story-takeaway')?.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-compare-mix]');
    if (!btn) return;
    const parsed = parseMixInput(btn.dataset.compareMix || '');
    if (!parsed.ok) return;
    saveUndoSnapshot();
    state.staged.clear();
    for (const { symbol, moles } of parsed.entries) state.staged.set(symbol, moles);
    state.activeStoryId = null;
    syncConditionInputs();
    renderStoriesActiveState();
    renderCrucible();
    applyFilter();
    updateConditionReadout();
    triggerFoley('confirm');
    compute();
  });
}

// ---------------------------------------------------------------------------
// Benchmarks
// ---------------------------------------------------------------------------
function parseMix(mix) {
  const out = [];
  for (const part of String(mix).split(',')) {
    const [symbol, moles] = part.split(':');
    const n = moles === undefined || moles.trim() === '' ? 1 : Number(moles);
    if (symbol && TENSOR_BY_SYMBOL[symbol.trim()] && Number.isFinite(n) && n > 0) {
      out.push([symbol.trim(), n]);
    }
  }
  return out;
}

function bindBenchmarks() {
  $('#benchmark-strip')?.addEventListener('click', (event) => {
    const pill = event.target.closest('.bench-pill');
    if (!pill) return;
    saveUndoSnapshot();
    const mix = parseMix(pill.dataset.mix || '');
    state.staged.clear();
    for (const [symbol, moles] of mix) state.staged.set(symbol, moles);
    if (pill.dataset.temp) {
      state.T = Number(pill.dataset.temp);
      const slider = $('#temp-slider');
      if (slider) slider.value = state.T;
    }
    state.activeStoryId = null;
    renderStoriesActiveState();
    renderCrucible();
    applyFilter();
    updateConditionReadout();
    compute();
  });
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------
function bindControls() {
  $('#search-input')?.addEventListener('input', (event) => {
    state.search = event.target.value;
    applyFilter();
    if (searchPulseTimer) clearTimeout(searchPulseTimer);
    if (!state.busy) setKmState('thinking', 520);
    searchPulseTimer = setTimeout(() => {
      if (!state.busy) setKmState('idle');
    }, 520);
  });

  $('#category-filters')?.addEventListener('click', (event) => {
    const tab = event.target.closest('.cat-tab');
    if (!tab) return;
    state.category = tab.dataset.category;
    $$('.cat-tab').forEach((t) => {
      const active = t === tab;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    applyFilter();
    triggerFoley('click');
  });

  $('#temp-slider')?.addEventListener('input', (event) => {
    state.T = Number(event.target.value);
    updateConditionReadout({ animate: true });
    updateEllinghamChartSVG();
    applyFilter();
    if (!state.busy) setKmState('thinking', 420);
    if (state.live && state.staged.size > 0) scheduleLiveCompute(140);
  });

  $('#pressure-slider')?.addEventListener('input', (event) => {
    state.logP = Number(event.target.value);
    updateConditionReadout();
    if (state.live && state.staged.size > 0) scheduleLiveCompute(140);
  });

  $('#supercell-select')?.addEventListener('change', (event) => {
    state.supercell = Number(event.target.value);
    if (state.live && state.staged.size > 0) scheduleLiveCompute(120);
  });

  // Periodic table tap mode toggle (INSPECT / STAGE)
  $('#table-mode-toggle')?.addEventListener('click', (event) => {
    const btn = event.target.closest('.mode-toggle-btn');
    if (!btn) return;
    setTableMode(btn.dataset.mode);
    triggerFoley('click');
  });

  // Interactive candidate comparison
  $('#reaction-candidates')?.addEventListener('click', (event) => {
    const row = event.target.closest('.candidate-row[data-candidate-index]');
    if (!row) return;
    compareCandidate(Number(row.dataset.candidateIndex));
  });
  $('#reaction-candidates')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const row = event.target.closest('.candidate-row[data-candidate-index]');
    if (!row) return;
    event.preventDefault();
    compareCandidate(Number(row.dataset.candidateIndex));
  });
  $('#reset-winner-btn')?.addEventListener('click', resetToWinner);

  // Export buttons (XYZ / JSON / PNG)
  $('#export-xyz-btn')?.addEventListener('click', () => {
    const geom = state.previewGeometry || state.lastResult?.primary?.geometry;
    if (!geom?.atoms?.length) return;
    const name = state.previewCandidate?.formula || state.lastResult?.primary?.formula || 'chemiverse';
    const xyz = geometryToXYZ(geom, `${name} (${Math.round(state.T)} K)`);
    downloadText(`${name.replace(/[^A-Za-z0-9_-]/g, '_')}.xyz`, xyz, 'chemical/x-xyz');
    triggerFoley('confirm');
  });
  $('#export-json-btn')?.addEventListener('click', () => {
    if (!state.lastResult) return;
    const name = state.previewCandidate?.formula || state.lastResult?.primary?.formula || 'chemiverse';
    const json = resultToJSON(state.lastResult, {
      T: state.T,
      P: Math.pow(10, state.logP),
      supercell: state.supercell,
      staged: [...state.staged.entries()],
    });
    downloadText(`${name.replace(/[^A-Za-z0-9_-]/g, '_')}.json`, json, 'application/json');
    triggerFoley('confirm');
  });
  $('#export-png-btn')?.addEventListener('click', () => {
    const viz = visualizers.reaction;
    if (!viz) return;
    const name = state.previewCandidate?.formula || state.lastResult?.primary?.formula || 'chemiverse';
    const filename = `${name.replace(/[^A-Za-z0-9_-]/g, '_')}.png`;
    const dataUrl = viz.exportPNG?.();
    if (dataUrl) {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } else {
      downloadCanvasPNG(viz.getCanvas?.(), filename);
    }
    triggerFoley('confirm');
  });

  $('#synthesize-btn')?.addEventListener('click', compute);

  $('#close-modal-btn')?.addEventListener('click', closeModal);
  $('#element-modal')?.addEventListener('click', (event) => {
    if (event.target.id === 'element-modal') closeModal();
  });
  $('#tab-bohr')?.addEventListener('click', () => setModalTab('bohr'));
  $('#tab-allotrope')?.addEventListener('click', () => setModalTab('allotrope'));

  $('#send-to-lab-btn')?.addEventListener('click', () => {
    if (!state.selected) return;
    addElement(state.selected);
    closeModal();
    $('#reaction-lab-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('#toggle-spacefilling-modal')?.addEventListener('click', (event) => {
    const on = visualizers.element?.setSpaceFilling();
    event.currentTarget.classList.toggle('active', !!on);
  });
  $('#reset-3d-modal')?.addEventListener('click', () => visualizers.element?.resetView());
  $('#toggle-spacefilling-lab')?.addEventListener('click', (event) => {
    const on = visualizers.reaction?.setSpaceFilling();
    event.currentTarget.classList.toggle('active', !!on);
  });
  $('#reset-3d-lab')?.addEventListener('click', () => visualizers.reaction?.resetView());

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (!$('#element-modal')?.classList.contains('hidden')) closeModal();
      else if (state.search) {
        state.search = '';
        const input = $('#search-input');
        if (input) input.value = '';
        applyFilter();
      }
    }
    if ((event.key === '/' || (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)))
      && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      event.preventDefault();
      $('#search-input')?.focus();
    }
    if (event.key.toLowerCase() === 'c'
      && !event.metaKey && !event.ctrlKey && !event.altKey
      && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)
      && $('#element-modal')?.classList.contains('hidden')) {
      compute();
    }
    if ((event.key === 'Enter' || event.key === ' ') && document.activeElement?.id === 'temp-slider') {
      event.preventDefault();
      compute();
    }

    // Keep Tab inside the inspection dialog while it is open.
    if (event.key === 'Tab' && !$('#element-modal')?.classList.contains('hidden')) {
      const focusable = $$('#element-modal button, #element-modal [href], #element-modal input, #element-modal select, #element-modal [tabindex]:not([tabindex="-1"])')
        .filter((el) => !el.disabled && el.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  // Keep the inert "ESC" badge honest.
  const searchKey = $('.search-key-badge');
  if (searchKey) searchKey.textContent = 'ESC';

  // KM-OS mood, field & foley controls --------------------------------
  $('#mood-pill')?.addEventListener('click', () => {
    moodIndex = (moodIndex + 1) % MOODS.length;
    applyMood(MOODS[moodIndex]);
    triggerFoley('click');
  });

  $('#field-pill')?.addEventListener('click', () => {
    fieldIndex = (fieldIndex + 1) % FIELDS.length;
    applyField(FIELDS[fieldIndex]);
    triggerFoley('click');
  });

  $('#foley-pill')?.addEventListener('click', () => {
    foleyEnabled = !foleyEnabled;
    $('#foley-pill')?.setAttribute('aria-pressed', String(foleyEnabled));
    writePreference('km-foley', foleyEnabled ? 'on' : 'off');
    scrambleText($('#foley-text'), `FOLEY: ${foleyEnabled ? 'ON' : 'OFF'}`);
    if (foleyEnabled) playTick('confirm');
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function boot() {
  const storedMood = readPreference('km-mood');
  applyMood(MOODS.includes(storedMood) ? storedMood : 'riso-day', { announce: false });

  const storedField = readPreference('km-field');
  const initialField = FIELDS.find(([id]) => id === storedField) || FIELDS[0];

  const asciiCanvas = document.getElementById('ascii-canvas');
  if (asciiCanvas) {
    livingField = new LivingField(asciiCanvas, { behavior: initialField[0] });
    livingField.start();
  }
  applyField(initialField, { announce: false });

  foleyEnabled = readPreference('km-foley') === 'on';
  $('#foley-pill')?.setAttribute('aria-pressed', String(foleyEnabled));
  setText('#foley-text', `FOLEY: ${foleyEnabled ? 'ON' : 'OFF'}`);

  const storedLive = readPreference('km-live');
  state.live = storedLive === null ? true : storedLive === 'on';
  updateLiveToggleUI();

  buildPeriodicTable();
  setTableMode('inspect');
  renderStories();
  bindStories();
  bindCrucibleEvents();
  bindBenchmarks();
  bindControls();
  renderRecentRuns();
  updateUndoButton();
  updateConditionReadout();
  renderCrucible();
  applyFilter();
  startWorker();
  setKmState('idle');

  // Hydrate from shareable URL hash when present; otherwise default to Water.
  const applySharedHash = () => {
    const shared = decodeShareHash(window.location.hash);
    if (!shared?.staged?.length) return false;
    state.staged.clear();
    for (const [symbol, moles] of shared.staged) state.staged.set(symbol, moles);
    state.T = shared.T;
    state.logP = shared.logP;
    state.supercell = shared.supercell;
    state.activeStoryId = null;
    syncConditionInputs();
    renderStoriesActiveState();
    return true;
  };
  if (!applySharedHash()) {
    state.staged.set('H', 2);
    state.staged.set('O', 1);
  }
  window.addEventListener('hashchange', () => {
    if (applySharedHash()) {
      updateConditionReadout();
      renderCrucible();
      applyFilter();
      compute();
    }
  });
  updateConditionReadout();
  renderCrucible();
  applyFilter();
  compute();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
