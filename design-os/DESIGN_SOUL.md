# DESIGN SYSTEM DIRECTIVE: KINETIC MONOCHROME OS (CHEMIVERSE)

This repository is governed by **Kinetic Monochrome OS (KM-OS)**.

## Mandatory Soul Analysis (Chemiverse Scientific Instrument)

1. **Project Soul & Metaphor**: **Quantum Wavefield (`quantumWavefield`)** — concentric interfering orbital wavefunctions and nodal contours rendered in monochrome ASCII (`+`, `*`, `/`, `\`, `:`, `.`). In `thinking` (Gibbs simplex solving), waves swirl inward; in `surge` (reaction completion), radial crests expand outward; in `error`, static glitch glyphs (`!`, `?`, `#`) surface briefly.
2. **Adaptive Mood Selection**: Defaults to `observatory` (deep obsidian slate `#121417` + instrument amber `#E2A459` / sage `#72B38E`), with live `<html data-mood="...">` switching across all 4 KM-OS moods (`observatory`, `nocturne`, `almanac`, `solstice`). Strictly honors the **85% tactile monochrome / 15% warm focal accent** ratio.
3. **The Focal Entity**: **The Atomic Probe (`.hero-sprite`)** — a crisp pixel-grid orbital nucleus sprite anchored in the lower-right viewport with `data-state="idle | thinking | surge | error"` posture transitions.
4. **Liveliness Choreography**:
   - Temperature slider & mood switches trigger `scrambleText()` on regime/telemetry readouts.
   - Computing a reaction transitions `LivingField` and `.hero-sprite` through `thinking` → `surge` (or `error`), with optional WebAudio `playTick()` tactile foley.
   - Candidate species Gibbs bars and thermodynamic telemetry use character-native `asciiBar` / `brailleSparkline` readouts.
5. **HUD Architecture**: All periodic tiles, inspection modals, reaction crucible, and methods cards live in translucent `.km-hud` surfaces (`backdrop-filter: blur(var(--hud-blur))`), dashed `.km-divider` separators, and `JetBrains Mono` with `tabular-nums`.
