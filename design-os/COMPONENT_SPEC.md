# Kinetic Monochrome OS — Component & State Machine Spec

## 4-Layer Viewport Architecture

1. **Layer 0 — Adaptive Matte Canvas (`--canvas-bg`)**: Controlled by `<html data-mood="observatory | nocturne | almanac | solstice">`.
2. **Layer 1 — Living ASCII Field (`z-index: 1`)**: `LivingField` `<canvas id="ascii-canvas">` running `quantumWavefield` (or `lattice` / `topography` / `orbital` / `constellation` / `currents`).
3. **Layer 1.5 — Field Scrim & Scanlines (`z-index: 2–3`)**: `.field-scrim` radial containment plus an adaptive scanline layer keep the substrate atmospheric behind the HUD.
4. **Layer 2 — Warm Focal Entity (`z-index: 4`)**: `.probe-cluster` / `.hero-sprite` pixel-grid orbital nucleus (`km-pixel`) with stepped bobbing (`steps(4)`) and a monospace state readout.
5. **Layer 3 — Tactile Terminal HUD (`z-index: 10`)**: `.km-hud` translucent containers, `.km-corners` box ticks, dashed `.km-divider`, `.km-btn` / `.km-btn-primary`, and `tabular-nums` monospace readouts.

## Focal Entity & Field State Machine

- `idle`: `1.0x` wavefield drift, calm stepped bobbing.
- `thinking`: `2.2x` inward swirl during Gibbs simplex computation.
- `surge`: `3.2x` outward burst on reaction completion.
- `error`: `2.6x` glitch turbulence (`! ? # /`) in `--state-err`.
