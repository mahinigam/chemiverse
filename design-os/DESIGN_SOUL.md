# DESIGN SYSTEM DIRECTIVE: KINETIC MONOCHROME OS (CHEMIVERSE)

This repository is governed by **Kinetic Monochrome OS (KM-OS)**. The four
invariants — 85/15 contrast, living substrate, dual cadence, honest monospace —
are non-negotiable. Everything below is the Chemiverse-specific adaptation.

## Mandatory Soul Analysis (Chemiverse Scientific Instrument)

1. **Project Soul & Metaphor**: **Quantum Wavefield (`quantumWavefield`)** —
   concentric interfering orbital wavefunctions and nodal contours rendered in
   monochrome ASCII (`+`, `*`, `/`, `\`, `·`, `.`). In `thinking` (Gibbs simplex
   solving), waves swirl inward; in `surge` (reaction completion), radial crests
   expand outward; in `error`, static glitch glyphs (`!`, `?`, `#`) surface
   briefly. A secondary `lattice` behaviour renders crystal-plane nodes and
   cleavage traces, and the field is selectable from the header rail.
2. **Adaptive Mood Selection**: Defaults to `observatory` (deep obsidian slate
   `#121417` + instrument amber `#E2A459` / sage `#72B38E`), with live
   `<html data-mood="...">` switching across all four KM-OS moods
   (`observatory`, `nocturne`, `almanac`, `solstice`). Moods persist in local
   storage. Strictly honors the **85% tactile monochrome / 15% warm focal
   accent** ratio: category tints are deliberately desaturated, and warm colour
   is spent only on the probe, staged elements, primary actions, live status,
   and focal metric values.
3. **The Focal Entity**: **The Atomic Probe (`.probe-cluster` / `.hero-sprite`)** —
   a crisp pixel-grid orbital nucleus sprite anchored in the lower-right
   viewport with `data-state="idle | thinking | surge | error"` posture
   transitions and a monospace state readout (`IDLE`, `THINKING`, `SURGE`,
   `ERROR`).
4. **Liveliness Choreography**:
   - Searching and thermal scrubbing briefly drive the field to `thinking`;
     the thermal ASCII meter and phase badge update under the slider.
   - Temperature and pressure readouts, the balanced equation, and focal
     reaction metrics are decoded with `scrambleText()`.
   - Computing a reaction transitions `LivingField` and `.hero-sprite` through
     `thinking` → `surge` (or `error`), with braille solve glyphs in the
     primary action and optional WebAudio `playTick()` tactile foley.
   - Candidate species use a `brailleSparkline()` ΔG profile and per-row
     `asciiBar()` magnitude meters; the crucible empty state is a miniature
     ASCII scene rather than a generic placeholder.
5. **HUD Architecture**: Periodic tiles, inspection modal, reaction crucible,
   result panes, and methods cards live in translucent `.km-hud` surfaces
   (`backdrop-filter: blur(var(--hud-blur))`), `.km-corners` box-drawing ticks,
   dashed `.km-divider` separators, and `JetBrains Mono` with `tabular-nums`.
   A field scrim and adaptive scanline layer keep the substrate atmospheric
   without competing with the crisp foreground.
